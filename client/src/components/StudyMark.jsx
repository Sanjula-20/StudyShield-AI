import { BookOpen, Sparkles } from 'lucide-react';

export default function StudyMark({ size = 24 }) {
  return (
    <span className="study-mark" style={{ width: size, height: size }} aria-hidden="true">
      <BookOpen size={size} strokeWidth={1.8} />
      <Sparkles className="study-mark-spark" size={Math.round(size * 0.45)} strokeWidth={2.1} />
    </span>
  );
}
