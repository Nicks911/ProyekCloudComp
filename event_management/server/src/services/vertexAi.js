import { GoogleGenAI } from '@google/genai';
import { z } from 'zod';
import { db } from '../db/index.js';
import { httpError } from '../utils/httpError.js';

export const DEFAULT_VERTEX_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_VERTEX_LOCATION = 'global';

export const generateDescriptionSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(160),
  category: z.string().trim().max(80).optional().default(''),
  location: z.string().trim().max(200).optional().default(''),
  targetAudience: z.string().trim().max(120).optional().default(''),
  highlights: z.string().trim().max(500).optional().default(''),
  tone: z.enum(['engaging', 'professional', 'academic', 'casual']).optional().default('engaging'),
  language: z.enum(['en', 'id']).optional().default('en'),
});

export function getVertexAiConfig() {
  const project = (process.env.GOOGLE_CLOUD_PROJECT || '').trim();
  const location = (process.env.VERTEX_AI_LOCATION || DEFAULT_VERTEX_LOCATION).trim();
  const model = (process.env.VERTEX_AI_MODEL || DEFAULT_VERTEX_MODEL).trim();
  const fallbackModel = (
    process.env.VERTEX_AI_FALLBACK_MODEL
    ?? (model === DEFAULT_VERTEX_MODEL ? 'gemini-3.5-flash-lite' : '')
  ).trim();
  const fallbackLocation = (process.env.VERTEX_AI_FALLBACK_LOCATION || location).trim();
  const mockEnabled = process.env.VERTEX_AI_MOCK === 'true';
  return {
    project,
    location,
    model,
    fallbackModel,
    fallbackLocation,
    mockEnabled,
    configured: Boolean(project) || mockEnabled,
  };
}

export function getAiMode() {
  const config = getVertexAiConfig();
  if (config.mockEnabled) return 'mock';
  if (config.project) return `vertex-ai (${config.model})`;
  return 'unconfigured';
}

function buildPrompts(input) {
  const languageLabel = input.language === 'id' ? 'Indonesian' : 'English';
  const systemInstruction = [
    'You are an experienced university campus event communications writer.',
    `Write a clear, compelling, accurate event description in ${languageLabel}.`,
    'Keep it between 90 and 180 words, organized into 2 concise paragraphs plus up to 3 short bullet highlights if helpful.',
    'Do not invent dates, times, ticket prices, or speaker names that were not provided.',
    'Output plain text only without markdown headers (#) or HTML.',
  ].join(' ');

  const lines = [
    `Event Title: ${input.title}`,
    `Tone: ${input.tone}`,
    input.category ? `Category: ${input.category}` : null,
    input.location ? `Location: ${input.location}` : null,
    input.targetAudience ? `Target Audience: ${input.targetAudience}` : null,
    input.highlights ? `Key Highlights / Notes: ${input.highlights}` : null,
  ].filter(Boolean);

  return {
    systemInstruction,
    prompt: `Generate a student-facing campus event description using these details:\n${lines.join('\n')}`,
  };
}

function createMockDescription(input) {
  if (input.language === 'id') {
    return `${input.title} merupakan kegiatan kampus${input.category ? ` dalam kategori ${input.category}` : ''}${input.location ? ` yang diselenggarakan di ${input.location}` : ''}. Acara ini dirancang${input.targetAudience ? ` untuk ${input.targetAudience}` : ' bagi mahasiswa'} dengan gaya ${input.tone} agar peserta mendapatkan wawasan praktis serta pengalaman kolaboratif.${input.highlights ? `\n\nSorotan utama acara: ${input.highlights}.` : ''}`;
  }
  return `Join us for ${input.title}${input.category ? `, an exciting ${input.category} session` : ''}${input.location ? ` hosted at ${input.location}` : ''}. Tailored${input.targetAudience ? ` for ${input.targetAudience}` : ' for campus students'}, this event brings participants together for hands-on learning and community connection.${input.highlights ? `\n\nHighlights include: ${input.highlights}.` : ''}`;
}

function extractInteractionText(interaction) {
  if (!interaction) return '';
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }

  if (Array.isArray(interaction.steps)) {
    const parts = [];
    for (const step of interaction.steps) {
      if (step?.type === 'model_output' && Array.isArray(step.content)) {
        for (const item of step.content) {
          if (item?.type === 'text' && typeof item.text === 'string') {
            parts.push(item.text);
          }
        }
      }
    }
    const combined = parts.join('').trim();
    if (combined) return combined;
  }

  if (Array.isArray(interaction.outputs)) {
    const parts = interaction.outputs
      .filter((item) => typeof item?.text === 'string')
      .map((item) => item.text);
    const combined = parts.join('').trim();
    if (combined) return combined;
  }

  return '';
}

async function callSingleModel({ ai, model, location, systemInstruction, prompt }) {
  let primaryError = null;

  if (location === 'global' && ai.interactions?.create) {
    try {
      const interaction = await ai.interactions.create({
        model,
        system_instruction: systemInstruction,
        input: prompt,
        store: false,
        generation_config: {
          max_output_tokens: 2048,
          thinking_level: 'minimal',
        },
      });
      const text = extractInteractionText(interaction);
      if (text) return text;

      console.warn('Vertex AI interactions.create returned empty text; falling back to models.generateContent if available.', {
        model,
        status: interaction?.status,
        stepTypes: Array.isArray(interaction?.steps) ? interaction.steps.map((s) => s?.type) : null,
      });
    } catch (error) {
      if (error?.status === 429) {
        throw error;
      }
      primaryError = error;
      console.warn('Vertex AI interactions.create failed; falling back to models.generateContent if available:', {
        status: error?.status,
        message: error?.message,
        model,
        location,
      });
    }
  }

  if (ai.models?.generateContent) {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: {
        systemInstruction,
        maxOutputTokens: 2048,
      },
    });
    const text = (response?.text || '').trim();
    if (text) return text;
  }

  if (primaryError) {
    throw primaryError;
  }
  return '';
}

async function callVertexAi({ createClient, config, systemInstruction, prompt }) {
  const ai = createClient(config.location);
  try {
    const text = await callSingleModel({
      ai,
      model: config.model,
      location: config.location,
      systemInstruction,
      prompt,
    });
    if (text) return { text, usedModel: config.model, usedLocation: config.location };
  } catch (error) {
    const hasFallback = Boolean(config.fallbackModel && config.fallbackModel !== config.model);
    if (error?.status !== 429 || !hasFallback) {
      throw error;
    }
    console.warn(`Vertex AI 429 on ${config.model} @ ${config.location}; trying fallback ${config.fallbackModel} @ ${config.fallbackLocation}.`);
    const fallbackAi = config.fallbackLocation === config.location
      ? ai
      : createClient(config.fallbackLocation);
    const fallbackText = await callSingleModel({
      ai: fallbackAi,
      model: config.fallbackModel,
      location: config.fallbackLocation,
      systemInstruction,
      prompt,
    });
    return {
      text: fallbackText,
      usedModel: config.fallbackModel,
      usedLocation: config.fallbackLocation,
    };
  }

  return { text: '', usedModel: config.model, usedLocation: config.location };
}

export async function generateEventDescription(rawInput, {
  organizerId = null,
  clientFactory = null,
} = {}) {
  const input = generateDescriptionSchema.parse(rawInput);
  const config = getVertexAiConfig();

  if (!config.configured) {
    throw httpError(
      503,
      'Gemini on Vertex AI is not configured. Set GOOGLE_CLOUD_PROJECT (or VERTEX_AI_MOCK=true for offline dev).',
      { expose: true },
    );
  }

  let description;
  let usedModel = config.model;
  let usedLocation = config.location;
  let provider = 'vertex-ai';

  if (config.mockEnabled && !clientFactory) {
    description = createMockDescription(input);
    provider = 'vertex-ai-mock';
  } else {
    const createClient = (targetLocation) => (
      clientFactory
        ? clientFactory({ ...config, location: targetLocation })
        : new GoogleGenAI({
          vertexai: true,
          project: config.project,
          location: targetLocation,
        })
    );

    const { systemInstruction, prompt } = buildPrompts(input);
    try {
      const result = await callVertexAi({ createClient, config, systemInstruction, prompt });
      description = result.text;
      usedModel = result.usedModel;
      usedLocation = result.usedLocation;
    } catch (error) {
      console.error('Vertex AI generation failed:', {
        status: error?.status,
        name: error?.name,
        message: error?.message,
        model: config.model,
        location: config.location,
      });
      const status = error?.status && error.status >= 400 && error.status < 500 ? error.status : 502;
      throw httpError(
        status,
        `Vertex AI error (${config.model} @ ${config.location}): ${error?.message || 'Request failed'}`,
        { expose: true },
      );
    }
  }

  if (!description) {
    throw httpError(502, `Gemini on Vertex AI (${usedModel}) returned an empty event description.`, {
      expose: true,
    });
  }

  if (organizerId) {
    await db.collection('aiGenerations').add({
      organizerId,
      title: input.title,
      model: usedModel,
      location: usedLocation,
      tone: input.tone,
      language: input.language,
      provider,
      createdAt: new Date(),
    }).catch((error) => {
      console.error('Failed to record AI generation audit entry:', error);
    });
  }

  return {
    description,
    model: usedModel,
    location: usedLocation,
    provider,
  };
}
