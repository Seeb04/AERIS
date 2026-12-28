import { facilityDayKey, formatDayKey, formatTime } from './time.js';

export default function TimeCapsule({
  label,
  startAt,
  endAt,
  durationMinutes = null,
  tone = 'proposed',
  compact = false,
  meta = null,
}) {
  if (!startAt || !endAt) {
    return null;
  }
  const startKey = facilityDayKey(startAt);
  const endKey = facilityDayKey(endAt);
  const sameDay = startKey === endKey;
  const minutes =
    durationMinutes ??
    Math.max(1, Math.round((new Date(endAt).getTime() - new Date(startAt).getTime()) / 60000));
  const dateLabel = (key) => formatDayKey(key, { weekday: true });

  if (compact) {
    return (
      <div className={`time-capsule time-capsule-${tone} time-capsule-compact`}>
        <div className="time-capsule-body">
          {label ? <span className="time-capsule-compact-label">{label}</span> : null}
          <span className="time-capsule-date">{dateLabel(startKey)}</span>
          <span className="time-capsule-times">
            <span className="time-capsule-time">{formatTime(startAt)}</span>
            <span className="time-capsule-arrow" aria-hidden="true">
              →
            </span>
            {!sameDay ? <span className="time-capsule-date">{dateLabel(endKey)}</span> : null}
            <span className="time-capsule-time">{formatTime(endAt)}</span>
          </span>
          {tone === 'proposed' ? (
            <span className="time-capsule-duration">{minutes} min</span>
          ) : null}
          {meta ? <span className="time-capsule-meta">{meta}</span> : null}
        </div>
      </div>
    );
  }

  return (
    <div className={`time-capsule time-capsule-${tone}`}>
      <span className="time-capsule-label">{label}</span>
      <div className="time-capsule-body">
        <span className="time-capsule-date">{dateLabel(startKey)}</span>
        <span className="time-capsule-times">
          <span className="time-capsule-time">{formatTime(startAt)}</span>
          <span className="time-capsule-arrow" aria-hidden="true">
            →
          </span>
          {!sameDay ? <span className="time-capsule-date">{dateLabel(endKey)}</span> : null}
          <span className="time-capsule-time">{formatTime(endAt)}</span>
        </span>
        {tone === 'proposed' ? (
          <span className="time-capsule-duration">{minutes} min</span>
        ) : null}
      </div>
    </div>
  );
}
