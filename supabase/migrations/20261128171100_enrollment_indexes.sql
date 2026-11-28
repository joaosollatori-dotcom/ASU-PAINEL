SET LOCAL search_path TO asu, public;

CREATE INDEX enrollment_applications_created_enrollment_idx
    ON enrollment_applications(created_enrollment) WHERE created_enrollment IS NOT NULL;
CREATE INDEX enrollment_applications_created_student_idx
    ON enrollment_applications(created_student) WHERE created_student IS NOT NULL;
CREATE INDEX enrollment_events_student_idx
    ON enrollment_events(student) WHERE student IS NOT NULL;
CREATE INDEX enrollment_events_unit_idx ON enrollment_events(unit);
CREATE INDEX enrollment_phases_year_idx ON enrollment_phases(year);
CREATE INDEX enrollment_settings_year_idx ON enrollment_settings(year);
CREATE INDEX guardian_profiles_unit_idx ON guardian_profiles(unit);
CREATE INDEX reenrollment_invitations_destination_class_idx
    ON reenrollment_invitations(destination_class) WHERE destination_class IS NOT NULL;
CREATE INDEX reenrollment_invitations_guardian_idx
    ON reenrollment_invitations(guardian) WHERE guardian IS NOT NULL;
CREATE INDEX reenrollment_invitations_unit_idx ON reenrollment_invitations(unit);
CREATE INDEX student_documents_unit_idx ON student_documents(unit);
CREATE INDEX uniform_requests_unit_idx ON uniform_requests(unit);
