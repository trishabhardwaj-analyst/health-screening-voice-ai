const COMPLETENESS_LABEL = {
  complete: "Complete intake",
  partial: "Partial intake",
  minimal: "Minimal information collected",
};

export default function Report({ report, onNewCall }) {
  return (
    <div className="report-card">
      <div className={`completeness-tag tag-${report.completeness}`}>
        {COMPLETENESS_LABEL[report.completeness] || report.completeness}
      </div>

      <h2>Health Screening Report</h2>

      <div className="report-grid">
        <Field label="Patient" value={report.patientName} />
        <Field label="Chief concern" value={report.chiefComplaint} />
        <Field label="Duration" value={report.duration} />
        <Field label="Severity" value={report.severity} />
      </div>

      <ListField label="Associated symptoms" items={report.associatedSymptoms} empty="None reported" />

      {report.flaggedConcerns && report.flaggedConcerns.length > 0 && (
        <div className="flagged-block">
          <h3>Flagged for follow-up</h3>
          <ul>
            {report.flaggedConcerns.map((c, i) => (
              <li key={i}>{c}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="summary-block">
        <h3>Summary</h3>
        <p>{report.summary}</p>
      </div>

      <button className="primary-btn" onClick={onNewCall}>
        Start a New Call
      </button>
    </div>
  );
}

function Field({ label, value }) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <span className="field-value">{value || "Not provided"}</span>
    </div>
  );
}

function ListField({ label, items, empty }) {
  return (
    <div className="list-field">
      <span className="field-label">{label}</span>
      {items && items.length > 0 ? (
        <ul>
          {items.map((item, i) => (
            <li key={i}>{item}</li>
          ))}
        </ul>
      ) : (
        <span className="field-value">{empty}</span>
      )}
    </div>
  );
}
