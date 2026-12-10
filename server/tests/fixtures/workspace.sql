-- Дополнение базовой схемы стенда для Канбана, приглашений и уведомлений.
CREATE TABLE todo_task (
    task_id bigint PRIMARY KEY,
    type varchar(10) NOT NULL DEFAULT 'TODO' REFERENCES task_type(type) CHECK (type = 'TODO'),
    title varchar(200) NOT NULL,
    FOREIGN KEY (task_id, type) REFERENCES task(id, type) ON DELETE CASCADE
);
CREATE TABLE kanban_column (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    todo_task_id bigint NOT NULL REFERENCES todo_task(task_id) ON DELETE CASCADE,
    title varchar(100) NOT NULL,
    position integer NOT NULL DEFAULT 0,
    color varchar(7) CHECK (color ~ '^#[0-9A-Fa-f]{6}$')
);
CREATE TABLE card_status (id integer PRIMARY KEY, name varchar(30) NOT NULL UNIQUE);
INSERT INTO card_status VALUES (0,'В работе'), (1,'Выполнена');
CREATE TABLE kanban_card (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kanban_column_id bigint NOT NULL REFERENCES kanban_column(id) ON DELETE CASCADE,
    card_status_id integer NOT NULL DEFAULT 0 REFERENCES card_status(id),
    title varchar(200) NOT NULL,
    description text,
    work_date timestamptz,
    position integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE kanban_tag (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id bigint NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    name varchar(50) NOT NULL,
    color_code varchar(7) DEFAULT '#808080',
    CONSTRAINT uk_kanban_tag UNIQUE (project_id, name)
);
CREATE TABLE kanban_tags_applies (
    kanban_tag_id bigint REFERENCES kanban_tag(id) ON DELETE CASCADE,
    kanban_card_id bigint REFERENCES kanban_card(id) ON DELETE CASCADE,
    PRIMARY KEY (kanban_tag_id, kanban_card_id)
);
CREATE TABLE card_participants (
    project_participant_id bigint REFERENCES project_participants(id) ON DELETE CASCADE,
    kanban_card_id bigint REFERENCES kanban_card(id) ON DELETE CASCADE,
    PRIMARY KEY (project_participant_id, kanban_card_id)
);
CREATE TABLE card_comments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kanban_card_id bigint NOT NULL REFERENCES kanban_card(id) ON DELETE CASCADE,
    author_id bigint REFERENCES users(id) ON DELETE SET NULL,
    content text NOT NULL CHECK (length(btrim(content)) > 0),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamptz
);
CREATE TABLE kanban_card_files (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    kanban_card_id bigint NOT NULL REFERENCES kanban_card(id) ON DELETE CASCADE,
    file_path varchar(512) NOT NULL,
    uploaded_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE friend_status (id integer PRIMARY KEY, name varchar(30) NOT NULL UNIQUE);
INSERT INTO friend_status VALUES (1,'PENDING'), (2,'ACCEPTED');
CREATE TABLE friends (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    requester_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    addressee_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    friend_status_id integer NOT NULL DEFAULT 1 REFERENCES friend_status(id),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    accepted_at timestamptz,
    CHECK (requester_id <> addressee_id)
);
CREATE UNIQUE INDEX uk_friends_pair ON friends (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));
CREATE TABLE invitation_status (id integer PRIMARY KEY, name varchar(30) NOT NULL UNIQUE);
INSERT INTO invitation_status VALUES (1,'PENDING'), (2,'ACCEPTED'), (3,'DECLINED'), (4,'CANCELED');
CREATE TABLE project_invitations (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    project_id bigint NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    inviter_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    invitee_user_id bigint REFERENCES users(id) ON DELETE CASCADE,
    invitee_email varchar(255),
    invitation_status_id integer NOT NULL DEFAULT 1 REFERENCES invitation_status(id),
    created_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
    responded_at timestamptz,
    CHECK (num_nonnulls(invitee_user_id, invitee_email) = 1)
);
CREATE UNIQUE INDEX uk_invitation_pending_user ON project_invitations (project_id, invitee_user_id)
    WHERE invitation_status_id = 1 AND invitee_user_id IS NOT NULL;
CREATE UNIQUE INDEX uk_invitation_pending_email ON project_invitations (project_id, lower(invitee_email))
    WHERE invitation_status_id = 1 AND invitee_email IS NOT NULL;

INSERT INTO notification_type VALUES ('PROJECT_INVITATION'), ('CARD_COMMENT'), ('TASK_STATUS_CHANGED'),
    ('FRIEND_REQUEST'), ('FRIEND_ACCEPTED');
