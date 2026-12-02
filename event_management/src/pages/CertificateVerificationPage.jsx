import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiRequest } from '../api.js';

export function CertificateVerificationPage() {
  const { code } = useParams();
  const [certificate, setCertificate] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    apiRequest(`/api/certificates/verify/${encodeURIComponent(code)}`)
      .then(setCertificate)
      .catch((requestError) => setError(requestError.message))
      .finally(() => setLoading(false));
  }, [code]);

  return (
    <section className="section page-section auth-page">
      <span className="eyebrow">Certificate verification</span>
      <h1>{loading ? 'Verifying...' : certificate?.verified ? 'Certificate verified' : 'Verification failed'}</h1>
      {error && <p className="form-error" role="alert">{error}</p>}
      {certificate && <dl className="event-facts">
        <div><dt>Certificate number</dt><dd>{certificate.certificateNumber}</dd></div>
        <div><dt>Participant</dt><dd>{certificate.studentName}</dd></div>
        <div><dt>Event</dt><dd>{certificate.eventTitle}</dd></div>
        <div><dt>Event date</dt><dd>{new Date(certificate.eventDate).toLocaleDateString()}</dd></div>
        <div><dt>Issued</dt><dd>{new Date(certificate.issuedAt).toLocaleDateString()}</dd></div>
      </dl>}
      <Link to="/events" className="text-button">Browse campus events</Link>
    </section>
  );
}
