import { useEffect, useState } from 'react';
import './StudyCompanion.css';

const encouragements = [
  { face: '😊', message: 'Study well!' },
  { face: '🤓', message: 'Stay curious!' },
  { face: '😄', message: 'Keep it up!' },
  { face: '😌', message: 'One step at a time.' }
];

export default function StudyCompanion({ enabled, cancellation }) {
  const [visit, setVisit] = useState(0);
  const [showVisit, setShowVisit] = useState(false);
  const [showCancellation, setShowCancellation] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setShowVisit(false);
      return;
    }
    const interval = setInterval(() => {
      if (document.hidden || showCancellation) return;
      setVisit(current => current + 1);
      setShowVisit(true);
    }, 10_000);
    return () => clearInterval(interval);
  }, [enabled, showCancellation]);

  useEffect(() => {
    if (!cancellation) return;
    setShowCancellation(true);
    setShowVisit(false);
    const timeout = setTimeout(() => setShowCancellation(false), 3700);
    return () => clearTimeout(timeout);
  }, [cancellation]);

  if (!showCancellation && (!enabled || !showVisit)) return null;
  const cue = showCancellation
    ? { face: '😠', message: 'Session cancelled' }
    : encouragements[(visit - 1) % encouragements.length];

  return (
    <div key={showCancellation ? `cancel-${cancellation}` : `visit-${visit}`}
      className={`study-companion${showCancellation ? ' study-companion-cancelled' : ''}`} aria-hidden="true"
      onAnimationEnd={event => {
        if (event.target === event.currentTarget && !showCancellation) setShowVisit(false);
      }}>
      <div className="study-companion-person">
        <div className="study-companion-face">{cue.face}</div>
        <div className="study-companion-body">
          <i className="study-companion-arm" />
          <i className="study-companion-arm far" />
          <i className="study-companion-leg" />
          <i className="study-companion-leg far" />
        </div>
      </div>
      <span className="study-companion-message">{cue.message}</span>
    </div>
  );
}
