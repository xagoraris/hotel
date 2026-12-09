-- Νέα αρχική: ομάδες Εστιατόριο / Transfer & κρατήσεις / Υπηρεσίες. Οι ειδικές φόρμες αναγνωρίζονται από το services.slug.
alter table public.services add column if not exists slug text;
update public.services set slug = 'table' where kind = 'restaurant' and slug is null;
insert into public.services (kind, slug, name_el, name_en, description_el, description_en, price_unit, max_persons, sort)
select * from (values
 ('rental', 'scooter', 'Ενοικίαση μηχανακιού', 'Scooter rental', 'Μηχανάκι για να γυρίσετε το νησί. Χρειάζεται δίπλωμα μοτοσυκλέτας.', 'A scooter to explore the island. A motorcycle licence is required.', 'on_request', 2, 3),
 ('yachting', 'catamaran', 'Κρουαζιέρα με καταμαράν', 'Catamaran cruise', 'Κρουαζιέρα με καταμαράν στην καλντέρα, με κολύμπι και φαγητό.', 'Catamaran cruise in the caldera with swimming stops and a meal.', 'on_request', 20, 3),
 ('other', 'cleaning', 'Room service – καθαριότητα', 'Room service – housekeeping', 'Καθαρισμός δωματίου, αλλαγή πετσετών ή σεντονιών την ώρα που σας βολεύει.', 'Room cleaning, fresh towels or linen at a time that suits you.', 'on_request', 1, 1),
 ('other', 'wakeup', 'Wake-up call', 'Wake-up call', 'Θα σας καλέσουμε στο δωμάτιο την ώρα που θα ορίσετε.', 'We will call your room at the time you choose.', 'on_request', 1, 2),
 ('other', 'checkout', 'Αίτημα για check-out', 'Check-out request', 'Πρόωρη αναχώρηση, late check-out ή box breakfast για νωρίς το πρωί.', 'Early departure, late check-out or a box breakfast for an early start.', 'on_request', 10, 3)
) v(kind, slug, name_el, name_en, description_el, description_en, price_unit, max_persons, sort)
where not exists (select 1 from public.services s where s.slug = v.slug);
-- tablet_home: η λίστα υπηρεσιών επιστρέφει και το slug (select id, kind, slug, name_el, ...).
