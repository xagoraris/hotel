-- Λογαριασμός πελάτη: υπόλοιπο από το Hotelizer (hz_balance, paid) + χρεώσεις δωματίου της εφαρμογής.
alter table public.reservations add column if not exists hz_balance numeric(10,2);
-- tablet_home: νέο κλειδί 'billing' = { stay, paid, extras, balance, from_pms, hz_balance_known, charges[] } για την τρέχουσα διαμονή.
-- admin_import_hotelizer: αν η γραμμή έχει paid / balance, ενημερώνει reservations.paid και reservations.hz_balance.
-- (Εφαρμόστηκαν στη βάση με επεξεργασία των υπαρχόντων σωμάτων συναρτήσεων.)
