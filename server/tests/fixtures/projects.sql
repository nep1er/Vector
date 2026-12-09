-- Базовые таблицы для сценариев регистрации и работы с проектами.
-- Остальные таблицы этого стенда создаются миграциями приложения.
CREATE TABLE users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    username varchar(50) NOT NULL UNIQUE,
    email varchar(255) NOT NULL UNIQUE,
    password_hash varchar(255) NOT NULL,
    avatar_url varchar(255),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE project (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    title varchar(150) NOT NULL,
    description text,
    avatar_url varchar(255),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE project_participants (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id bigint NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    UNIQUE (project_id, user_id)
);

CREATE TABLE project_roles (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id bigint NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    name varchar(50) NOT NULL,
    UNIQUE (project_id, name)
);

CREATE TABLE access_rights (
    id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name varchar(50) NOT NULL UNIQUE
);
INSERT INTO access_rights (name) VALUES ('READ'), ('WRITE'), ('EXECUTE'), ('ADMIN');

CREATE TABLE assigned_roles (
    project_participant_id bigint REFERENCES project_participants(id) ON DELETE CASCADE,
    project_role_id integer REFERENCES project_roles(id) ON DELETE CASCADE,
    PRIMARY KEY (project_participant_id, project_role_id)
);

CREATE TABLE role_access_rights (
    project_role_id integer REFERENCES project_roles(id) ON DELETE CASCADE,
    access_right_id integer REFERENCES access_rights(id) ON DELETE CASCADE,
    PRIMARY KEY (project_role_id, access_right_id)
);

CREATE TABLE task_type (type varchar(20) PRIMARY KEY);
INSERT INTO task_type (type) VALUES ('ROADMAP'), ('TODO');

CREATE TABLE task (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id bigint NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    type varchar(20) NOT NULL REFERENCES task_type(type),
    title varchar(255) NOT NULL,
    description text,
    start_date timestamptz,
    end_date timestamptz,
    parent_roadmap_id bigint REFERENCES task(id) ON DELETE CASCADE,
    UNIQUE (id, type),
    CHECK (start_date <= end_date)
);
CREATE UNIQUE INDEX uk_single_main_roadmap_per_project ON task (project_id)
    WHERE type = 'ROADMAP' AND parent_roadmap_id IS NULL;

CREATE TABLE roadmap_task (
    task_id bigint PRIMARY KEY,
    type varchar(20) NOT NULL DEFAULT 'ROADMAP' CHECK (type = 'ROADMAP'),
    title varchar(255) NOT NULL,
    FOREIGN KEY (task_id, type) REFERENCES task(id, type) ON DELETE CASCADE
);

CREATE TABLE notification_type (type varchar(30) PRIMARY KEY);
CREATE TABLE notifications (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type varchar(30) NOT NULL REFERENCES notification_type(type),
    payload jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(payload) = 'object'),
    is_read boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    read_at timestamptz
);

CREATE TABLE storage_resource_type (type varchar(10) PRIMARY KEY);
INSERT INTO storage_resource_type (type) VALUES ('FILE'), ('LINK');

CREATE TABLE project_storage (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id bigint NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    name varchar(100) NOT NULL,
    description text,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (project_id, name)
);

CREATE TABLE storage_files (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_storage_id bigint NOT NULL REFERENCES project_storage(id) ON DELETE CASCADE,
    resource_type varchar(10) NOT NULL REFERENCES storage_resource_type(type),
    name varchar(255) NOT NULL,
    resource_path varchar(2048) NOT NULL,
    uploaded_by bigint REFERENCES users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CHECK (resource_type <> 'LINK' OR resource_path ~* '^https?://')
);
