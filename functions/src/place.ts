/**
 * Where Wall·ette keeps its data and runs its server, from 1.15.2: Google's
 * Mumbai region, with the functions beside the database, as Firebase advises
 * (each call reads and writes it several times). A database can't change
 * place, so this is a second one; the first, which Firebase calls (default),
 * is in the US and was copied here (scripts/move-database.mjs).
 *
 * The app has the same two in services/firebaseConfig.ts, and
 * scripts/check-database-place.mjs holds every piece to them.
 */
export const DATABASE = 'mumbai';
export const REGION = 'asia-south1';
