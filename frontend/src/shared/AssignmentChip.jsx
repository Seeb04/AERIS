import { shortDateTime } from './time.js';

export default function AssignmentChip({ state = 'unassigned', at, technician, progress }) {
  let text;
  if (state === 'booked') {
    text = `Booked ${shortDateTime(at)}${technician ? ` · ${technician}` : ''}`;
  } else if (state === 'proposed') {
    text = `Proposed ${shortDateTime(at)}`;
  } else if (state === 'in_progress') {
    text = `In progress${progress != null ? ` · ${progress}%` : ''}`;
  } else if (state === 'completed') {
    text = 'Completed';
  } else {
    text = 'Unassigned';
  }
  return <span className={`assignment-chip is-${state}`}>{text}</span>;
}
