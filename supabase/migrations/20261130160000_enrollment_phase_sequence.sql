SET LOCAL search_path TO asu;
SELECT setval(
  pg_get_serial_sequence('asu.enrollment_phases', 'id'),
  COALESCE((SELECT max(id) FROM enrollment_phases), 1),
  (SELECT max(id) FROM enrollment_phases) IS NOT NULL
);
