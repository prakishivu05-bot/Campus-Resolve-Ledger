import { ShieldAlert } from 'lucide-react';
import '../ResolutionVerification.css';

/**
 * Resolution Verification is exclusively performed by the complaint-owning Student
 * via POST /api/resolutions/:id/verify. There is no Administrator resolution
 * approval/dispute workflow in the backend lifecycle.
 */
function ResolutionVerification() {
  return (
    <div className="rv-page">
      <section className="rv-page-header">
        <div>
          <h1>Resolution Verification</h1>
          <p>
            Resolution acceptance and dispute verification are handled directly by the
            complaint-owning student.
          </p>
        </div>
      </section>

      <div className="rv-empty">
        <ShieldAlert size={28} />
        <p>
          Administrator resolution verification is not part of the active workflow.
          Students verify submitted resolutions directly from their portal.
        </p>
      </div>
    </div>
  );
}

export default ResolutionVerification;
