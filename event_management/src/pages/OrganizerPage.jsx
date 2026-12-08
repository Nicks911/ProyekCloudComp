import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiRequest } from '../api.js';

const initialForm = {
  title: '',
  description: '',
  category: '',
  location: '',
  startDate: '',
  endDate: '',
  registrationDeadline: '',
  capacity: '50',
  price: '0',
};

const initialAiOptions = {
  targetAudience: '',
  highlights: '',
  tone: 'engaging',
  language: 'en',
};

function toIsoDate(value) {
  return new Date(value).toISOString();
}

function formatDate(value) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

export function OrganizerPage() {
  const fileInputRef = useRef(null);
  const [form, setForm] = useState(initialForm);
  const [aiOptions, setAiOptions] = useState(initialAiOptions);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [aiError, setAiError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [poster, setPoster] = useState(null);

  async function loadEvents() {
    try {
      setEvents(await apiRequest('/api/events/managed'));
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  useEffect(() => {
    loadEvents();
  }, []);

  function updateField(event) {
    setForm({ ...form, [event.target.name]: event.target.value });
  }

  function updateAiField(event) {
    setAiOptions({ ...aiOptions, [event.target.name]: event.target.value });
  }

  async function generateDescription() {
    setAiError('');
    setNotice('');
    if (form.title.trim().length < 3) {
      setAiError('Enter an event title (at least 3 characters) before generating a description.');
      return;
    }

    setGenerating(true);
    try {
      const result = await apiRequest('/api/events/generate-description', {
        method: 'POST',
        body: JSON.stringify({
          title: form.title,
          category: form.category,
          location: form.location,
          ...aiOptions,
        }),
      });
      setForm((current) => ({ ...current, description: result.description }));
      setNotice(`Description generated with Gemini on Vertex AI (${result.model}). Review or edit before saving.`);
    } catch (requestError) {
      setAiError(requestError.message);
    } finally {
      setGenerating(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const created = await apiRequest('/api/events', {
        method: 'POST',
        body: JSON.stringify({
          ...form,
          startDate: toIsoDate(form.startDate),
          endDate: toIsoDate(form.endDate),
          registrationDeadline: toIsoDate(form.registrationDeadline),
        }),
      });
      if (poster) {
        const upload = new FormData();
        upload.append('poster', poster);
        await apiRequest(`/api/events/${created.id}/poster`, { method: 'POST', body: upload });
      }
      setForm(initialForm);
      setAiOptions(initialAiOptions);
      setPoster(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
      setNotice('Event saved as draft.');
      await loadEvents();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelEvent(id) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/events/${id}/cancel`, { method: 'POST' });
      setNotice('Event cancelled.');
      await loadEvents();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  async function submitForApproval(id) {
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/events/${id}/submit`, { method: 'POST' });
      setNotice('Event submitted for administrator approval.');
      await loadEvents();
    } catch (requestError) {
      setError(requestError.message);
    }
  }

  return (
    <section className="section page-section organizer-page">
      <span className="eyebrow">For organizers</span>
      <h1>Manage your events.</h1>
      <div className="organizer-layout">
        <form className="event-form" onSubmit={submit}>
          <h2>Create event</h2>
          <input name="title" value={form.title} onChange={updateField} placeholder="Event title" minLength="3" maxLength="160" required />

          <div className="ai-panel">
            <div className="ai-panel__header">
              <div>
                <span className="eyebrow">Vertex AI · Gemini</span>
                <strong>AI description assistant</strong>
              </div>
              <button
                className="button button--secondary"
                type="button"
                onClick={generateDescription}
                disabled={generating}
              >
                {generating ? 'Generating...' : 'Generate description'}
              </button>
            </div>
            <div className="form-grid">
              <input
                name="targetAudience"
                value={aiOptions.targetAudience}
                onChange={updateAiField}
                placeholder="Target audience (optional)"
                maxLength="120"
              />
              <input
                name="highlights"
                value={aiOptions.highlights}
                onChange={updateAiField}
                placeholder="Key highlights / speakers (optional)"
                maxLength="500"
              />
              <label>Tone
                <select name="tone" value={aiOptions.tone} onChange={updateAiField}>
                  <option value="engaging">Engaging</option>
                  <option value="professional">Professional</option>
                  <option value="academic">Academic</option>
                  <option value="casual">Casual</option>
                </select>
              </label>
              <label>Language
                <select name="language" value={aiOptions.language} onChange={updateAiField}>
                  <option value="en">English</option>
                  <option value="id">Indonesian</option>
                </select>
              </label>
            </div>
            {aiError && <p className="form-error" role="alert">{aiError}</p>}
          </div>

          <textarea name="description" value={form.description} onChange={updateField} placeholder="Describe the event" rows="5" minLength="10" maxLength="5000" required />
          <div className="form-grid">
            <input name="category" value={form.category} onChange={updateField} placeholder="Category" minLength="2" maxLength="80" required />
            <input name="location" value={form.location} onChange={updateField} placeholder="Location" minLength="2" maxLength="200" required />
            <label>Starts<input name="startDate" type="datetime-local" value={form.startDate} onChange={updateField} required /></label>
            <label>Ends<input name="endDate" type="datetime-local" value={form.endDate} onChange={updateField} required /></label>
            <label>Registration closes<input name="registrationDeadline" type="datetime-local" value={form.registrationDeadline} onChange={updateField} required /></label>
            <label>Capacity<input name="capacity" type="number" min="1" max="100000" value={form.capacity} onChange={updateField} required /></label>
            <label>Price<input name="price" type="number" min="0" max="1000000" step="0.01" value={form.price} onChange={updateField} required /></label>
          </div>
          <label>Poster image (JPEG, PNG, or WebP, up to 5 MB)
            <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={(change) => setPoster(change.target.files?.[0] || null)} />
          </label>
          {error && <p className="form-error" role="alert">{error}</p>}
          {notice && <p className="form-success" role="status">{notice}</p>}
          <button className="button button--primary" type="submit" disabled={submitting}>{submitting ? 'Saving...' : 'Save draft'}</button>
        </form>
        <div className="managed-events">
          <h2>Your events</h2>
          {!events.length && <p className="lead">No events yet.</p>}
          {events.map((event) => (
            <article className="managed-event" key={event.id}>
              <div>
                <strong>{event.title}</strong>
                <span>{event.status} · {formatDate(event.startDate)}</span>
                {event.reviewNote && <span className="form-error">{event.reviewNote}</span>}
                <Link className="text-button" to={`/organize/events/${event.id}`}>Participants &amp; attendance</Link>
              </div>
              <div className="managed-event__actions">
                {(event.status === 'DRAFT' || event.status === 'REJECTED') && <button className="text-button" type="button" onClick={() => submitForApproval(event.id)}>Submit for approval</button>}
                {event.status !== 'CANCELLED' && <button className="text-button" type="button" onClick={() => cancelEvent(event.id)}>Cancel</button>}
              </div>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}
