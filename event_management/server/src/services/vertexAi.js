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
  const mockEnabled = process.env.VERTEX_AI_MOCK === 'true';
  return {
    project,
    location,
    model,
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
    );
  }

  let description;
  let provider = 'vertex-ai';

  if (config.mockEnabled && !clientFactory) {
    description = createMockDescription(input);
    provider = 'vertex-ai-mock';
  } else {
    const ai = clientFactory
      ? clientFactory(config)
      : new GoogleGenAI({
        enterprise: true,
        project: config.project,
        location: config.location,
      });

    const { systemInstruction, prompt } = buildPrompts(input);

    if (config.location === 'global' && ai.interactions?.create) {
      const interaction = await ai.interactions.create({
        model: config.model,
        system_instruction: systemInstruction,
        input: prompt,
        store: false,
        generation_config: {
          max_output_tokens: 700,
          thinking_level: 'low',
        },
      });
      description = (interaction.output_text || '').trim();
    } else {
      const response = await ai.models.generateContent({
        model: config.model,
        contents: prompt,
        config: {
          systemInstruction,
          maxOutputTokens: 700,
        },
      });
      description = (response.text || '').trim();
    }
  }

  if (!description) {
    throw httpError(502, 'Gemini on Vertex AI returned an empty event description');
  }

  if (organizerId) {
    await db.collection('aiGenerations').add({
      organizerId,
      title: input.title,
      model: config.model,
      location: config.location,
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
    model: config.model,
    location: config.location,
    provider,
  };
}
