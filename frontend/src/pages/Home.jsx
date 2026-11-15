import {
  ShieldCheck,
  ArrowRight,
  ClipboardList,
  Clock3,
  CheckCircle2,
  Users,
  Activity,
  Sparkles,
} from 'lucide-react';

import './Home.css';

function Home() {
  return (
    <div className="home-page">

      {/* NAVIGATION BAR */}
      <nav className="home-navbar">

        <div className="brand">
          <div className="brand-icon">
            <ShieldCheck size={25} />
          </div>

          <div>
            <div className="brand-name">Campus Resolve</div>
            <div className="brand-tagline">LEDGER · ACCOUNTABILITY SYSTEM</div>
          </div>
        </div>

        <div className="nav-links">
          <a href="#home">Home</a>
          <a href="#features">Features</a>
          <a href="#about">About</a>
          <a href="/login" className="nav-login">Login</a>
        </div>

      </nav>


      {/* HERO SECTION */}
      <section className="hero-section" id="home">

        <div className="hero-content">

          <div className="hero-badge">
            <span className="hero-badge-dot"></span>
            SMART CAMPUS ACCOUNTABILITY
          </div>

          <h1 className="hero-title">
            Every Complaint.
            <br />
            Every Commitment.
            <br />
            <span>Every Resolution.</span>
          </h1>

          <p className="hero-description">
            A transparent campus complaint management platform
            that transforms student concerns into accountable
            actions, trackable commitments and verified resolutions.
          </p>

          <div className="hero-actions">

            <a href="/login" className="primary-button">
  Get Started <ArrowRight size={16} />
</a>

          </div>

        </div>


        {/* DASHBOARD PREVIEW */}
        <div className="hero-visual">

          <div className="visual-card">

            <div className="visual-card-header">
              <div className="visual-card-title">
                Campus Overview
              </div>

              <div className="live-badge">
                ● LIVE TRACKING
              </div>
            </div>


            <div className="visual-stat">

              <div className="visual-stat-info">

                <div className="visual-stat-icon">
                  <ClipboardList size={21} />
                </div>

                <div>
                  <div className="visual-stat-label">
                    Total Complaints
                  </div>

                  <div className="visual-stat-value">248</div>
                </div>

              </div>

              <div className="visual-status">+12 this week</div>

            </div>


            <div className="visual-stat">

              <div className="visual-stat-info">

                <div className="visual-stat-icon">
                  <CheckCircle2 size={21} />
                </div>

                <div>
                  <div className="visual-stat-label">
                    Resolved Complaints
                  </div>

                  <div className="visual-stat-value">186</div>
                </div>

              </div>

              <div className="visual-status">75% resolved</div>

            </div>


            <div className="visual-stat">

              <div className="visual-stat-info">

                <div className="visual-stat-icon">
                  <Clock3 size={21} />
                </div>

                <div>
                  <div className="visual-stat-label">
                    Pending Complaints
                  </div>

                  <div className="visual-stat-value">62</div>
                </div>

              </div>

              <div className="visual-status">Being tracked</div>

            </div>

          </div>

        </div>

      </section>


      {/* FEATURES SECTION */}
      <section className="features-section" id="features">

        <div className="section-heading">

          <div className="section-label">
            WHY CAMPUS RESOLVE?
          </div>

          <h2 className="section-title">
            More Than Just Complaint Management
          </h2>

          <p className="section-description">
            A structured approach to campus problem-solving,
            where every issue has an owner, a deadline
            and a clear resolution path.
          </p>

        </div>


        <div className="feature-grid">

          <div className="feature-card">

            <div className="feature-icon">
              <ClipboardList size={23} />
            </div>

            <h3>Smart Complaint Management</h3>

            <p>
              Submit complaints, classify issues and
              route them to the appropriate department.
            </p>

          </div>


          <div className="feature-card">

            <div className="feature-icon">
              <Clock3 size={23} />
            </div>

            <h3>Deadline Accountability</h3>

            <p>
              Track commitments, monitor deadlines
              and identify delayed resolutions.
            </p>

          </div>


          <div className="feature-card">

            <div className="feature-icon">
              <Activity size={23} />
            </div>

            <h3>Live Complaint Tracking</h3>

            <p>
              Follow every complaint through its
              journey until the issue is resolved.
            </p>

          </div>


          <div className="feature-card">

            <div className="feature-icon">
              <Users size={23} />
            </div>

            <h3>Role-Based Access</h3>

            <p>
              Dedicated workspaces for students,
              faculty, HODs and management.
            </p>

          </div>


          <div className="feature-card">

            <div className="feature-icon">
              <ShieldCheck size={23} />
            </div>

            <h3>Verified Resolutions</h3>

            <p>
              Resolution evidence and student
              verification build trust and transparency.
            </p>

          </div>


          <div className="feature-card">

            <div className="feature-icon">
              <Sparkles size={23} />
            </div>

            <h3>AI-Assisted Classification</h3>

            <p>
              Intelligent complaint classification
              helps identify categories and routing suggestions.
            </p>

          </div>

        </div>

      </section>

    </div>
  );
}

export default Home;