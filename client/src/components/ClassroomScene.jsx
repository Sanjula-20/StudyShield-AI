import { BookOpen, Calculator, GraduationCap, LampDesk, Pencil, Ruler } from 'lucide-react';

const classroomIcons = [BookOpen, Pencil, GraduationCap, LampDesk, Calculator, Ruler];

export default function ClassroomScene() {
  return (
    <div className="classroom-background" aria-hidden="true">
      {classroomIcons.map((Icon, index) => (
        <span key={index} className="classroom-background-icon">
          <Icon strokeWidth={1.25} />
        </span>
      ))}
    </div>
  );
}
