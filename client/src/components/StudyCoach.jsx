import studyCoach from '../assets/study-coach.png';

export default function StudyCoach() {
  return (
    <figure className="study-coach">
      <figcaption className="study-coach-message">Study well!</figcaption>
      <img src={studyCoach} alt="A student at a desk giving an encouraging thumbs up" decoding="async" />
    </figure>
  );
}
