/**
 * Institutional Complaint Category Definitions and Mappings.
 *
 * Sourced from MySQL `categories` table in `campus_resolve_ledger_crl`.
 *
 * NOTE: The backend currently lacks a dedicated public GET /api/categories endpoint.
 * This category dictionary serves as the canonical client mapping to ensure
 * all submissions specify verified, active database category IDs.
 */

export const INSTITUTIONAL_CATEGORIES = Object.freeze([
  { id: 1, name: 'Infrastructure & Facilities', description: 'Classrooms, laboratory equipment, washrooms, electrical fixtures, elevators, water supply, and building repairs' },
  { id: 2, name: 'Academic & Examinations', description: 'Timetables, lecture scheduling, syllabus coverage, grade inquiries, and examination hall arrangements' },
  { id: 3, name: 'Hostel & Residential', description: 'Room maintenance, cleanliness, hostel amenities, security, water availability, and curfew management' },
  { id: 4, name: 'Cafeteria & Food Services', description: 'Food quality, hygiene, pricing, mess menu, dining hall maintenance, and drinking water dispensing' },
  { id: 5, name: 'IT & Network Services', description: 'Campus Wi-Fi connectivity, computer labs, portal access, email services, and student management systems' },
  { id: 6, name: 'Transportation & Parking', description: 'College bus schedules, vehicle parking allocations, transit passes, and safety on transit routes' },
  { id: 7, name: 'Library & Information Resources', description: 'Book availability, digital repository access, quiet study spaces, reference assistance, and lending policies' },
  { id: 8, name: 'Administrative & Student Accounts', description: 'Fee payment processing, scholarship documentation, ID cards, certificate issuance, and front-desk services' }
]);

export const CATEGORY_NAME_TO_ID = Object.freeze({
  // Canonical MySQL categories
  'Infrastructure & Facilities': 1,
  'Academic & Examinations': 2,
  'Hostel & Residential': 3,
  'Cafeteria & Food Services': 4,
  'IT & Network Services': 5,
  'Transportation & Parking': 6,
  'Library & Information Resources': 7,
  'Administrative & Student Accounts': 8,

  // Legacy frontend form alias options mapped to active MySQL category IDs
  Infrastructure: 1,
  Facilities: 1,
  Cleanliness: 1,
  Electrical: 1,
  Academics: 2,
  Hostel: 3,
  Cafeteria: 4,
  'IT Support': 5,
  IT: 5,
  Transportation: 6,
  Parking: 6,
  Library: 7,
  Administrative: 8,
  Accounts: 8,
  Other: 8
});

/**
 * Resolves a category name or ID to a verified numeric category ID.
 * @param {string|number} category
 * @returns {number}
 */
export function resolveCategoryId(category) {
  if (typeof category === 'number' && category > 0) {
    return category;
  }
  if (!category || typeof category !== 'string') {
    return 1;
  }
  const trimmed = category.trim();
  const numeric = Number(trimmed);
  if (Number.isInteger(numeric) && numeric > 0) {
    return numeric;
  }
  return CATEGORY_NAME_TO_ID[trimmed] || 1;
}
