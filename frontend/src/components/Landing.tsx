import { LandingPage } from "./LandingPage";
import { Footer } from "./Footer";

/** The "/" route: hero + features, then the footer. Default export so App can lazy-load it. */
export default function Landing() {
  return (
    <>
      <LandingPage />
      <Footer />
    </>
  );
}
