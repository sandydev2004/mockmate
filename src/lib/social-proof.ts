export interface Testimonial {
  id: string;
  name: string;
  college?: string;
  companyPlaced?: string;
  quote: string;
  role?: string;
  verified: boolean;
}

/**
 * Honest Social Proof Registry:
 * MockMate strictly refuses to render fake testimonials, invented placement statistics, or unauthorized corporate logos.
 * Populated ONLY when verified candidate testimonials exist. Empty by default so no unverified claims are shown.
 */
export const REAL_TESTIMONIALS: Testimonial[] = [];
