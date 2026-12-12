--
-- PostgreSQL database dump
--

\restrict zeIML2fipvXiu4FxtgET6mQEfTudLZJehjUuwfNSCWtlAYFQl4FBCDpUa5mAIVZ

-- Dumped from database version 18.4
-- Dumped by pg_dump version 18.4

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: uuid-ossp; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA public;


--
-- Name: EXTENSION "uuid-ossp"; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION "uuid-ossp" IS 'generate universally unique identifiers (UUIDs)';


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: access_rights; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.access_rights (
    id integer NOT NULL,
    name character varying(50) NOT NULL
);


--
-- Name: access_rights_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.access_rights ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.access_rights_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: assigned_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.assigned_roles (
    project_participant_id bigint NOT NULL,
    project_role_id integer NOT NULL
);


--
-- Name: card_comments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.card_comments (
    id bigint NOT NULL,
    kanban_card_id bigint NOT NULL,
    author_id bigint,
    content text NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp with time zone,
    CONSTRAINT chk_card_comments_content CHECK ((length(btrim(content)) > 0))
);


--
-- Name: card_comments_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.card_comments ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.card_comments_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: card_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.card_participants (
    project_participant_id bigint NOT NULL,
    kanban_card_id bigint NOT NULL
);


--
-- Name: card_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.card_status (
    id integer NOT NULL,
    name character varying(30) NOT NULL
);


--
-- Name: extension; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.extension (
    id bigint NOT NULL,
    slug character varying(48) NOT NULL,
    author_id bigint NOT NULL,
    name character varying(80) NOT NULL,
    summary character varying(300) DEFAULT ''::character varying NOT NULL,
    status character varying(10) DEFAULT 'ACTIVE'::character varying NOT NULL,
    removed_by bigint,
    removed_reason text,
    removed_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT extension_slug_check CHECK (((slug)::text ~ '^[a-z][a-z0-9-]{2,47}$'::text)),
    CONSTRAINT extension_status_check CHECK (((status)::text = ANY ((ARRAY['ACTIVE'::character varying, 'REMOVED'::character varying])::text[])))
);


--
-- Name: extension_audit; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.extension_audit (
    id bigint NOT NULL,
    project_id bigint NOT NULL,
    extension_id bigint NOT NULL,
    user_id bigint,
    method character varying(60) NOT NULL,
    ok boolean NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: extension_audit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.extension_audit ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.extension_audit_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: extension_ban; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.extension_ban (
    user_id bigint NOT NULL,
    reason text NOT NULL,
    banned_by bigint,
    banned_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: extension_data; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.extension_data (
    project_id bigint NOT NULL,
    extension_id bigint NOT NULL,
    collection character varying(32) NOT NULL,
    key character varying(64) NOT NULL,
    value jsonb NOT NULL,
    updated_by bigint,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT chk_extension_data_collection CHECK (((collection)::text ~ '^[a-z][a-z0-9_]{0,31}$'::text)),
    CONSTRAINT chk_extension_data_key CHECK (((key)::text ~ '^[A-Za-z0-9_.:-]{1,64}$'::text))
);


--
-- Name: extension_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.extension ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.extension_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: extension_report; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.extension_report (
    id bigint NOT NULL,
    extension_id bigint NOT NULL,
    reporter_id bigint,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    resolved_at timestamp with time zone,
    resolved_by bigint
);


--
-- Name: extension_report_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.extension_report ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.extension_report_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: extension_version; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.extension_version (
    id bigint NOT NULL,
    extension_id bigint NOT NULL,
    version character varying(32) NOT NULL,
    manifest jsonb NOT NULL,
    warnings jsonb DEFAULT '[]'::jsonb NOT NULL,
    sha256 character(64) NOT NULL,
    size_bytes integer NOT NULL,
    file_count integer NOT NULL,
    status character varying(10) DEFAULT 'PENDING'::character varying NOT NULL,
    uploaded_by bigint,
    reviewed_by bigint,
    reviewed_at timestamp with time zone,
    review_note text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT extension_version_manifest_check CHECK ((jsonb_typeof(manifest) = 'object'::text)),
    CONSTRAINT extension_version_status_check CHECK (((status)::text = ANY ((ARRAY['PENDING'::character varying, 'APPROVED'::character varying, 'REJECTED'::character varying])::text[])))
);


--
-- Name: extension_version_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.extension_version ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.extension_version_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: friend_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.friend_status (
    id integer NOT NULL,
    name character varying(30) NOT NULL
);


--
-- Name: friend_status_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.friend_status ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.friend_status_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: friends; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.friends (
    id bigint NOT NULL,
    requester_id bigint NOT NULL,
    addressee_id bigint NOT NULL,
    friend_status_id integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    accepted_at timestamp with time zone,
    CONSTRAINT chk_friends_not_self CHECK ((requester_id <> addressee_id))
);


--
-- Name: friends_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.friends ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.friends_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: invitation_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.invitation_status (
    id integer NOT NULL,
    name character varying(30) NOT NULL
);


--
-- Name: invitation_status_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.invitation_status ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.invitation_status_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: kanban_card; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kanban_card (
    id bigint NOT NULL,
    kanban_column_id bigint NOT NULL,
    card_status_id integer DEFAULT 0 NOT NULL,
    title character varying(200) NOT NULL,
    description text,
    work_date timestamp with time zone,
    "position" integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: kanban_card_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kanban_card_files (
    id bigint NOT NULL,
    kanban_card_id bigint NOT NULL,
    file_path character varying(512) NOT NULL,
    uploaded_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: kanban_card_files_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.kanban_card_files ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.kanban_card_files_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: kanban_card_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.kanban_card ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.kanban_card_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: kanban_column; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kanban_column (
    id bigint NOT NULL,
    todo_task_id bigint NOT NULL,
    title character varying(100) NOT NULL,
    "position" integer DEFAULT 0 NOT NULL,
    color character varying(7),
    CONSTRAINT ck_kanban_column_color CHECK (((color IS NULL) OR ((color)::text ~ '^#[0-9A-Fa-f]{6}$'::text)))
);


--
-- Name: kanban_column_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.kanban_column ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.kanban_column_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: kanban_tag; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kanban_tag (
    id bigint CONSTRAINT project_tag_id_not_null NOT NULL,
    project_id bigint CONSTRAINT project_tag_project_id_not_null NOT NULL,
    name character varying(50) CONSTRAINT project_tag_name_not_null NOT NULL,
    color_code character varying(7) DEFAULT '#808080'::character varying
);


--
-- Name: kanban_tag_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.kanban_tag ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.kanban_tag_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: kanban_tags_applies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.kanban_tags_applies (
    kanban_tag_id bigint CONSTRAINT tags_applies_project_tag_id_not_null NOT NULL,
    kanban_card_id bigint CONSTRAINT tags_applies_kanban_card_id_not_null NOT NULL
);


--
-- Name: moderation_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.moderation_log (
    id bigint NOT NULL,
    actor_id bigint,
    actor_name character varying(100) NOT NULL,
    action character varying(40) NOT NULL,
    target_type character varying(20) NOT NULL,
    target_id bigint,
    target_name character varying(200),
    reason text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: moderation_log_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.moderation_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.moderation_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: notification_settings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_settings (
    user_id bigint NOT NULL,
    category character varying(20) NOT NULL,
    hidden boolean DEFAULT false NOT NULL,
    CONSTRAINT notification_settings_category_check CHECK (((category)::text = ANY ((ARRAY['ROADMAP'::character varying, 'TODO'::character varying, 'CARD'::character varying, 'INVITES'::character varying, 'SYSTEM'::character varying])::text[])))
);


--
-- Name: TABLE notification_settings; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.notification_settings IS 'Какие категории уведомлений пользователь убирает в «Скрытые»';


--
-- Name: notification_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notification_type (
    type character varying(50) NOT NULL
);


--
-- Name: notifications; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notifications (
    id bigint NOT NULL,
    user_id bigint NOT NULL,
    type character varying(50) NOT NULL,
    payload jsonb DEFAULT '{}'::jsonb NOT NULL,
    is_read boolean DEFAULT false NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    read_at timestamp with time zone,
    CONSTRAINT chk_notifications_payload CHECK ((jsonb_typeof(payload) = 'object'::text))
);


--
-- Name: notifications_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.notifications ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.notifications_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: platform_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.platform_roles (
    user_id bigint NOT NULL,
    role character varying(20) NOT NULL,
    granted_by bigint,
    granted_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT platform_roles_role_check CHECK (((role)::text = 'MODERATOR'::text))
);


--
-- Name: project; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project (
    id bigint NOT NULL,
    title character varying(150) NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    avatar_url character varying(512)
);


--
-- Name: project_extension; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_extension (
    id bigint NOT NULL,
    project_id bigint NOT NULL,
    extension_id bigint NOT NULL,
    version_id bigint NOT NULL,
    granted_permissions text[] DEFAULT '{}'::text[] NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    installed_by bigint,
    installed_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: project_extension_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.project_extension ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.project_extension_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: project_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.project ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.project_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: project_invitations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_invitations (
    id bigint NOT NULL,
    project_id bigint NOT NULL,
    inviter_id bigint NOT NULL,
    invitee_user_id bigint,
    invitee_email character varying(255),
    invitation_status_id integer DEFAULT 1 NOT NULL,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    responded_at timestamp with time zone,
    CONSTRAINT chk_invitation_target CHECK ((num_nonnulls(invitee_user_id, invitee_email) = 1))
);


--
-- Name: project_invitations_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.project_invitations ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.project_invitations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: project_participants; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_participants (
    id bigint NOT NULL,
    project_id bigint NOT NULL,
    user_id bigint NOT NULL
);


--
-- Name: project_participants_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.project_participants ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.project_participants_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: project_roles; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_roles (
    id integer NOT NULL,
    project_id bigint NOT NULL,
    name character varying(50) NOT NULL
);


--
-- Name: project_roles_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.project_roles ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.project_roles_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: project_storage; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.project_storage (
    id bigint NOT NULL,
    project_id bigint NOT NULL,
    name character varying(100) NOT NULL,
    description text,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: project_storage_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.project_storage ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.project_storage_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: roadmap_task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.roadmap_task (
    task_id bigint NOT NULL,
    type character varying(10) DEFAULT 'ROADMAP'::character varying NOT NULL,
    title character varying(200) NOT NULL,
    CONSTRAINT roadmap_task_type_check CHECK (((type)::text = 'ROADMAP'::text))
);


--
-- Name: role_access_rights; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.role_access_rights (
    project_role_id integer NOT NULL,
    access_right_id integer NOT NULL
);


--
-- Name: storage_files; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.storage_files (
    id bigint NOT NULL,
    project_storage_id bigint NOT NULL,
    resource_type character varying(10) NOT NULL,
    name character varying(255) NOT NULL,
    resource_path character varying(2048) NOT NULL,
    uploaded_by bigint,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT chk_storage_files_link_url CHECK ((((resource_type)::text <> 'LINK'::text) OR ((resource_path)::text ~* '^https?://'::text)))
);


--
-- Name: storage_files_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.storage_files ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.storage_files_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: storage_resource_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.storage_resource_type (
    type character varying(10) NOT NULL
);


--
-- Name: storage_role_visibility; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.storage_role_visibility (
    project_storage_id bigint NOT NULL,
    project_role_id bigint NOT NULL,
    project_id bigint NOT NULL
);


--
-- Name: TABLE storage_role_visibility; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.storage_role_visibility IS 'Роли, которым видно хранилище. Нет строк — видно всем участникам проекта.';


--
-- Name: task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task (
    id bigint NOT NULL,
    project_id bigint NOT NULL,
    type character varying(10) NOT NULL,
    title character varying(200) NOT NULL,
    description text,
    start_date timestamp with time zone,
    end_date timestamp with time zone,
    parent_roadmap_id bigint,
    status_id integer DEFAULT 3 CONSTRAINT task_status_id_not_null1 NOT NULL,
    CONSTRAINT chk_task_dates CHECK (((start_date IS NULL) OR (end_date IS NULL) OR (start_date <= end_date)))
);


--
-- Name: task_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.task ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.task_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: task_role_visibility; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_role_visibility (
    task_id bigint NOT NULL,
    project_role_id bigint NOT NULL,
    project_id bigint NOT NULL
);


--
-- Name: task_shift; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_shift (
    id bigint NOT NULL,
    project_id bigint NOT NULL,
    roadmap_id bigint,
    roadmap_title character varying(200) NOT NULL,
    from_date date NOT NULL,
    shift_days integer NOT NULL,
    tasks_count integer DEFAULT 0 NOT NULL,
    comment text,
    created_by bigint,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    reverted_at timestamp with time zone,
    reverted_by bigint,
    CONSTRAINT task_shift_shift_days_check CHECK ((shift_days <> 0))
);


--
-- Name: TABLE task_shift; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.task_shift IS 'История смещений сроков на RoadMap (кнопка «Смещение сроков»)';


--
-- Name: task_shift_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.task_shift ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.task_shift_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: task_shift_item; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_shift_item (
    id bigint NOT NULL,
    shift_id bigint NOT NULL,
    task_id bigint,
    task_title character varying(200) NOT NULL,
    task_type character varying(10) NOT NULL,
    is_container boolean DEFAULT false NOT NULL,
    old_start timestamp with time zone,
    old_end timestamp with time zone,
    new_start timestamp with time zone,
    new_end timestamp with time zone
);


--
-- Name: TABLE task_shift_item; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.task_shift_item IS 'Задачи, затронутые смещением: старые и новые даты';


--
-- Name: task_shift_item_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.task_shift_item ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.task_shift_item_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: task_status; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_status (
    id integer NOT NULL,
    code character varying(20) NOT NULL,
    name character varying(30) NOT NULL
);


--
-- Name: task_status_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.task_status ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.task_status_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: task_tag; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_tag (
    id bigint NOT NULL,
    project_id bigint NOT NULL,
    name character varying(50) NOT NULL,
    color_code character varying(7) DEFAULT '#808080'::character varying NOT NULL,
    CONSTRAINT chk_task_tag_color CHECK (((color_code)::text ~ '^#[0-9A-Fa-f]{6}$'::text))
);


--
-- Name: task_tag_applies; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_tag_applies (
    task_id bigint NOT NULL,
    task_tag_id bigint NOT NULL,
    project_id bigint NOT NULL
);


--
-- Name: task_tag_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.task_tag ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.task_tag_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: task_type; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.task_type (
    type character varying(10) NOT NULL
);


--
-- Name: todo_task; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.todo_task (
    task_id bigint NOT NULL,
    type character varying(10) DEFAULT 'TODO'::character varying NOT NULL,
    title character varying(200) NOT NULL,
    CONSTRAINT todo_task_type_check CHECK (((type)::text = 'TODO'::text))
);


--
-- Name: user_extension; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.user_extension (
    user_id bigint NOT NULL,
    extension_id bigint NOT NULL,
    added_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: users; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.users (
    id bigint NOT NULL,
    username character varying(50) NOT NULL,
    email character varying(255) NOT NULL,
    password_hash character varying(255) NOT NULL,
    avatar_url character varying(512) DEFAULT NULL::character varying,
    created_at timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: users_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

ALTER TABLE public.users ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.users_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);


--
-- Name: access_rights access_rights_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_rights
    ADD CONSTRAINT access_rights_name_key UNIQUE (name);


--
-- Name: access_rights access_rights_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.access_rights
    ADD CONSTRAINT access_rights_pkey PRIMARY KEY (id);


--
-- Name: assigned_roles assigned_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assigned_roles
    ADD CONSTRAINT assigned_roles_pkey PRIMARY KEY (project_participant_id, project_role_id);


--
-- Name: card_comments card_comments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.card_comments
    ADD CONSTRAINT card_comments_pkey PRIMARY KEY (id);


--
-- Name: card_participants card_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.card_participants
    ADD CONSTRAINT card_participants_pkey PRIMARY KEY (project_participant_id, kanban_card_id);


--
-- Name: card_status card_status_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.card_status
    ADD CONSTRAINT card_status_name_key UNIQUE (name);


--
-- Name: card_status card_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.card_status
    ADD CONSTRAINT card_status_pkey PRIMARY KEY (id);


--
-- Name: extension_audit extension_audit_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_audit
    ADD CONSTRAINT extension_audit_pkey PRIMARY KEY (id);


--
-- Name: extension_ban extension_ban_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_ban
    ADD CONSTRAINT extension_ban_pkey PRIMARY KEY (user_id);


--
-- Name: extension_data extension_data_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_data
    ADD CONSTRAINT extension_data_pkey PRIMARY KEY (project_id, extension_id, collection, key);


--
-- Name: extension extension_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension
    ADD CONSTRAINT extension_pkey PRIMARY KEY (id);


--
-- Name: extension_report extension_report_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_report
    ADD CONSTRAINT extension_report_pkey PRIMARY KEY (id);


--
-- Name: extension extension_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension
    ADD CONSTRAINT extension_slug_key UNIQUE (slug);


--
-- Name: extension_version extension_version_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_version
    ADD CONSTRAINT extension_version_pkey PRIMARY KEY (id);


--
-- Name: friend_status friend_status_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friend_status
    ADD CONSTRAINT friend_status_name_key UNIQUE (name);


--
-- Name: friend_status friend_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friend_status
    ADD CONSTRAINT friend_status_pkey PRIMARY KEY (id);


--
-- Name: friends friends_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friends
    ADD CONSTRAINT friends_pkey PRIMARY KEY (id);


--
-- Name: invitation_status invitation_status_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitation_status
    ADD CONSTRAINT invitation_status_name_key UNIQUE (name);


--
-- Name: invitation_status invitation_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.invitation_status
    ADD CONSTRAINT invitation_status_pkey PRIMARY KEY (id);


--
-- Name: kanban_card_files kanban_card_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_card_files
    ADD CONSTRAINT kanban_card_files_pkey PRIMARY KEY (id);


--
-- Name: kanban_card kanban_card_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_card
    ADD CONSTRAINT kanban_card_pkey PRIMARY KEY (id);


--
-- Name: kanban_column kanban_column_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_column
    ADD CONSTRAINT kanban_column_pkey PRIMARY KEY (id);


--
-- Name: kanban_tag kanban_tag_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_tag
    ADD CONSTRAINT kanban_tag_pkey PRIMARY KEY (id);


--
-- Name: kanban_tags_applies kanban_tags_applies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_tags_applies
    ADD CONSTRAINT kanban_tags_applies_pkey PRIMARY KEY (kanban_tag_id, kanban_card_id);


--
-- Name: moderation_log moderation_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_log
    ADD CONSTRAINT moderation_log_pkey PRIMARY KEY (id);


--
-- Name: notification_settings notification_settings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_settings
    ADD CONSTRAINT notification_settings_pkey PRIMARY KEY (user_id, category);


--
-- Name: notification_type notification_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_type
    ADD CONSTRAINT notification_type_pkey PRIMARY KEY (type);


--
-- Name: notifications notifications_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_pkey PRIMARY KEY (id);


--
-- Name: platform_roles platform_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_roles
    ADD CONSTRAINT platform_roles_pkey PRIMARY KEY (user_id);


--
-- Name: project_extension project_extension_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_extension
    ADD CONSTRAINT project_extension_pkey PRIMARY KEY (id);


--
-- Name: project_invitations project_invitations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_invitations
    ADD CONSTRAINT project_invitations_pkey PRIMARY KEY (id);


--
-- Name: project_participants project_participants_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_participants
    ADD CONSTRAINT project_participants_pkey PRIMARY KEY (id);


--
-- Name: project project_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project
    ADD CONSTRAINT project_pkey PRIMARY KEY (id);


--
-- Name: project_roles project_roles_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_roles
    ADD CONSTRAINT project_roles_pkey PRIMARY KEY (id);


--
-- Name: project_storage project_storage_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_storage
    ADD CONSTRAINT project_storage_pkey PRIMARY KEY (id);


--
-- Name: roadmap_task roadmap_task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roadmap_task
    ADD CONSTRAINT roadmap_task_pkey PRIMARY KEY (task_id);


--
-- Name: role_access_rights role_access_rights_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_access_rights
    ADD CONSTRAINT role_access_rights_pkey PRIMARY KEY (project_role_id, access_right_id);


--
-- Name: storage_files storage_files_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storage_files
    ADD CONSTRAINT storage_files_pkey PRIMARY KEY (id);


--
-- Name: storage_resource_type storage_resource_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storage_resource_type
    ADD CONSTRAINT storage_resource_type_pkey PRIMARY KEY (type);


--
-- Name: storage_role_visibility storage_role_visibility_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storage_role_visibility
    ADD CONSTRAINT storage_role_visibility_pkey PRIMARY KEY (project_storage_id, project_role_id);


--
-- Name: task task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task
    ADD CONSTRAINT task_pkey PRIMARY KEY (id);


--
-- Name: task_role_visibility task_role_visibility_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_role_visibility
    ADD CONSTRAINT task_role_visibility_pkey PRIMARY KEY (task_id, project_role_id);


--
-- Name: task_shift_item task_shift_item_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_shift_item
    ADD CONSTRAINT task_shift_item_pkey PRIMARY KEY (id);


--
-- Name: task_shift task_shift_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_shift
    ADD CONSTRAINT task_shift_pkey PRIMARY KEY (id);


--
-- Name: task_status task_status_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_status
    ADD CONSTRAINT task_status_code_key UNIQUE (code);


--
-- Name: task_status task_status_name_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_status
    ADD CONSTRAINT task_status_name_key UNIQUE (name);


--
-- Name: task_status task_status_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_status
    ADD CONSTRAINT task_status_pkey PRIMARY KEY (id);


--
-- Name: task_tag_applies task_tag_applies_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_tag_applies
    ADD CONSTRAINT task_tag_applies_pkey PRIMARY KEY (task_id, task_tag_id);


--
-- Name: task_tag task_tag_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_tag
    ADD CONSTRAINT task_tag_pkey PRIMARY KEY (id);


--
-- Name: task_type task_type_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_type
    ADD CONSTRAINT task_type_pkey PRIMARY KEY (type);


--
-- Name: todo_task todo_task_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.todo_task
    ADD CONSTRAINT todo_task_pkey PRIMARY KEY (task_id);


--
-- Name: extension_version uk_extension_version; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_version
    ADD CONSTRAINT uk_extension_version UNIQUE (extension_id, version);


--
-- Name: kanban_tag uk_kanban_tag; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_tag
    ADD CONSTRAINT uk_kanban_tag UNIQUE (project_id, name);


--
-- Name: project_extension uk_project_extension; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_extension
    ADD CONSTRAINT uk_project_extension UNIQUE (project_id, extension_id);


--
-- Name: project_roles uk_project_role; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_roles
    ADD CONSTRAINT uk_project_role UNIQUE (project_id, name);


--
-- Name: project_roles uk_project_roles_id_project; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_roles
    ADD CONSTRAINT uk_project_roles_id_project UNIQUE (id, project_id);


--
-- Name: project_storage uk_project_storage; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_storage
    ADD CONSTRAINT uk_project_storage UNIQUE (project_id, name);


--
-- Name: project_storage uk_project_storage_id_project; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_storage
    ADD CONSTRAINT uk_project_storage_id_project UNIQUE (id, project_id);


--
-- Name: project_participants uk_project_user; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_participants
    ADD CONSTRAINT uk_project_user UNIQUE (project_id, user_id);


--
-- Name: task uk_task_id_project; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task
    ADD CONSTRAINT uk_task_id_project UNIQUE (id, project_id);


--
-- Name: task uk_task_id_type; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task
    ADD CONSTRAINT uk_task_id_type UNIQUE (id, type);


--
-- Name: task_tag uk_task_tag; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_tag
    ADD CONSTRAINT uk_task_tag UNIQUE (project_id, name);


--
-- Name: task_tag uk_task_tag_id_project; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_tag
    ADD CONSTRAINT uk_task_tag_id_project UNIQUE (id, project_id);


--
-- Name: user_extension user_extension_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_extension
    ADD CONSTRAINT user_extension_pkey PRIMARY KEY (user_id, extension_id);


--
-- Name: users users_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_email_key UNIQUE (email);


--
-- Name: users users_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);


--
-- Name: users users_username_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.users
    ADD CONSTRAINT users_username_key UNIQUE (username);


--
-- Name: idx_card_comments_author; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_card_comments_author ON public.card_comments USING btree (author_id);


--
-- Name: idx_card_comments_card; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_card_comments_card ON public.card_comments USING btree (kanban_card_id, created_at);


--
-- Name: idx_card_participants_card; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_card_participants_card ON public.card_participants USING btree (kanban_card_id);


--
-- Name: idx_extension_audit_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_extension_audit_project ON public.extension_audit USING btree (project_id, created_at DESC);


--
-- Name: idx_extension_author; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_extension_author ON public.extension USING btree (author_id);


--
-- Name: idx_extension_report_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_extension_report_open ON public.extension_report USING btree (created_at) WHERE (resolved_at IS NULL);


--
-- Name: idx_extension_version_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_extension_version_status ON public.extension_version USING btree (status, created_at);


--
-- Name: idx_friends_addressee; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_friends_addressee ON public.friends USING btree (addressee_id, friend_status_id);


--
-- Name: idx_friends_requester; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_friends_requester ON public.friends USING btree (requester_id, friend_status_id);


--
-- Name: idx_invitations_invitee_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invitations_invitee_email ON public.project_invitations USING btree (lower((invitee_email)::text));


--
-- Name: idx_invitations_invitee_user; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invitations_invitee_user ON public.project_invitations USING btree (invitee_user_id);


--
-- Name: idx_invitations_inviter; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_invitations_inviter ON public.project_invitations USING btree (inviter_id);


--
-- Name: idx_kanban_card_column_pos; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_kanban_card_column_pos ON public.kanban_card USING btree (kanban_column_id, "position");


--
-- Name: idx_kanban_card_files_card; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_kanban_card_files_card ON public.kanban_card_files USING btree (kanban_card_id);


--
-- Name: idx_kanban_column_todo_pos; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_kanban_column_todo_pos ON public.kanban_column USING btree (todo_task_id, "position");


--
-- Name: idx_kanban_tags_applies_card; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_kanban_tags_applies_card ON public.kanban_tags_applies USING btree (kanban_card_id);


--
-- Name: idx_moderation_log_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_moderation_log_created ON public.moderation_log USING btree (created_at DESC);


--
-- Name: idx_notifications_unread; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_unread ON public.notifications USING btree (user_id, created_at DESC) WHERE (NOT is_read);


--
-- Name: idx_notifications_user_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notifications_user_created ON public.notifications USING btree (user_id, created_at DESC);


--
-- Name: idx_project_extension_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_project_extension_project ON public.project_extension USING btree (project_id);


--
-- Name: idx_storage_files_storage; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_storage_files_storage ON public.storage_files USING btree (project_storage_id);


--
-- Name: idx_storage_files_uploader; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_storage_files_uploader ON public.storage_files USING btree (uploaded_by);


--
-- Name: idx_storage_role_visibility_role; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_storage_role_visibility_role ON public.storage_role_visibility USING btree (project_role_id);


--
-- Name: idx_task_dates; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_dates ON public.task USING btree (project_id, start_date, end_date);


--
-- Name: idx_task_parent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_parent ON public.task USING btree (parent_roadmap_id);


--
-- Name: idx_task_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_project ON public.task USING btree (project_id);


--
-- Name: idx_task_role_visibility_role; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_role_visibility_role ON public.task_role_visibility USING btree (project_role_id);


--
-- Name: idx_task_shift_item_shift; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_shift_item_shift ON public.task_shift_item USING btree (shift_id);


--
-- Name: idx_task_shift_project; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_shift_project ON public.task_shift USING btree (project_id, created_at DESC);


--
-- Name: idx_task_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_status ON public.task USING btree (project_id, status_id);


--
-- Name: idx_task_tag_applies_tag; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_task_tag_applies_tag ON public.task_tag_applies USING btree (task_tag_id);


--
-- Name: uk_friends_pair; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_friends_pair ON public.friends USING btree (LEAST(requester_id, addressee_id), GREATEST(requester_id, addressee_id));


--
-- Name: uk_invitation_pending_email; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_invitation_pending_email ON public.project_invitations USING btree (project_id, lower((invitee_email)::text)) WHERE ((invitation_status_id = 1) AND (invitee_email IS NOT NULL));


--
-- Name: uk_invitation_pending_user; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_invitation_pending_user ON public.project_invitations USING btree (project_id, invitee_user_id) WHERE ((invitation_status_id = 1) AND (invitee_user_id IS NOT NULL));


--
-- Name: uk_single_main_roadmap_per_project; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uk_single_main_roadmap_per_project ON public.task USING btree (project_id) WHERE (parent_roadmap_id IS NULL);


--
-- Name: assigned_roles assigned_roles_project_participant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assigned_roles
    ADD CONSTRAINT assigned_roles_project_participant_id_fkey FOREIGN KEY (project_participant_id) REFERENCES public.project_participants(id) ON DELETE CASCADE;


--
-- Name: assigned_roles assigned_roles_project_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.assigned_roles
    ADD CONSTRAINT assigned_roles_project_role_id_fkey FOREIGN KEY (project_role_id) REFERENCES public.project_roles(id) ON DELETE CASCADE;


--
-- Name: card_comments card_comments_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.card_comments
    ADD CONSTRAINT card_comments_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: card_comments card_comments_kanban_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.card_comments
    ADD CONSTRAINT card_comments_kanban_card_id_fkey FOREIGN KEY (kanban_card_id) REFERENCES public.kanban_card(id) ON DELETE CASCADE;


--
-- Name: card_participants card_participants_kanban_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.card_participants
    ADD CONSTRAINT card_participants_kanban_card_id_fkey FOREIGN KEY (kanban_card_id) REFERENCES public.kanban_card(id) ON DELETE CASCADE;


--
-- Name: card_participants card_participants_project_participant_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.card_participants
    ADD CONSTRAINT card_participants_project_participant_id_fkey FOREIGN KEY (project_participant_id) REFERENCES public.project_participants(id) ON DELETE CASCADE;


--
-- Name: extension_audit extension_audit_extension_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_audit
    ADD CONSTRAINT extension_audit_extension_id_fkey FOREIGN KEY (extension_id) REFERENCES public.extension(id) ON DELETE CASCADE;


--
-- Name: extension_audit extension_audit_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_audit
    ADD CONSTRAINT extension_audit_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: extension_audit extension_audit_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_audit
    ADD CONSTRAINT extension_audit_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: extension extension_author_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension
    ADD CONSTRAINT extension_author_id_fkey FOREIGN KEY (author_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: extension_ban extension_ban_banned_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_ban
    ADD CONSTRAINT extension_ban_banned_by_fkey FOREIGN KEY (banned_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: extension_ban extension_ban_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_ban
    ADD CONSTRAINT extension_ban_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: extension_data extension_data_extension_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_data
    ADD CONSTRAINT extension_data_extension_id_fkey FOREIGN KEY (extension_id) REFERENCES public.extension(id) ON DELETE CASCADE;


--
-- Name: extension_data extension_data_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_data
    ADD CONSTRAINT extension_data_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: extension_data extension_data_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_data
    ADD CONSTRAINT extension_data_updated_by_fkey FOREIGN KEY (updated_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: extension extension_removed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension
    ADD CONSTRAINT extension_removed_by_fkey FOREIGN KEY (removed_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: extension_report extension_report_extension_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_report
    ADD CONSTRAINT extension_report_extension_id_fkey FOREIGN KEY (extension_id) REFERENCES public.extension(id) ON DELETE CASCADE;


--
-- Name: extension_report extension_report_reporter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_report
    ADD CONSTRAINT extension_report_reporter_id_fkey FOREIGN KEY (reporter_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: extension_report extension_report_resolved_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_report
    ADD CONSTRAINT extension_report_resolved_by_fkey FOREIGN KEY (resolved_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: extension_version extension_version_extension_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_version
    ADD CONSTRAINT extension_version_extension_id_fkey FOREIGN KEY (extension_id) REFERENCES public.extension(id) ON DELETE CASCADE;


--
-- Name: extension_version extension_version_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_version
    ADD CONSTRAINT extension_version_reviewed_by_fkey FOREIGN KEY (reviewed_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: extension_version extension_version_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.extension_version
    ADD CONSTRAINT extension_version_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: roadmap_task fk_roadmap_task_type; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roadmap_task
    ADD CONSTRAINT fk_roadmap_task_type FOREIGN KEY (type) REFERENCES public.task_type(type);


--
-- Name: todo_task fk_todo_task_type; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.todo_task
    ADD CONSTRAINT fk_todo_task_type FOREIGN KEY (type) REFERENCES public.task_type(type);


--
-- Name: friends friends_addressee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friends
    ADD CONSTRAINT friends_addressee_id_fkey FOREIGN KEY (addressee_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: friends friends_friend_status_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friends
    ADD CONSTRAINT friends_friend_status_id_fkey FOREIGN KEY (friend_status_id) REFERENCES public.friend_status(id);


--
-- Name: friends friends_requester_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.friends
    ADD CONSTRAINT friends_requester_id_fkey FOREIGN KEY (requester_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: kanban_card kanban_card_card_status_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_card
    ADD CONSTRAINT kanban_card_card_status_id_fkey FOREIGN KEY (card_status_id) REFERENCES public.card_status(id);


--
-- Name: kanban_card_files kanban_card_files_kanban_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_card_files
    ADD CONSTRAINT kanban_card_files_kanban_card_id_fkey FOREIGN KEY (kanban_card_id) REFERENCES public.kanban_card(id) ON DELETE CASCADE;


--
-- Name: kanban_card kanban_card_kanban_column_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_card
    ADD CONSTRAINT kanban_card_kanban_column_id_fkey FOREIGN KEY (kanban_column_id) REFERENCES public.kanban_column(id) ON DELETE CASCADE;


--
-- Name: kanban_column kanban_column_todo_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_column
    ADD CONSTRAINT kanban_column_todo_task_id_fkey FOREIGN KEY (todo_task_id) REFERENCES public.todo_task(task_id) ON DELETE CASCADE;


--
-- Name: kanban_tag kanban_tag_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_tag
    ADD CONSTRAINT kanban_tag_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: kanban_tags_applies kanban_tags_applies_kanban_card_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_tags_applies
    ADD CONSTRAINT kanban_tags_applies_kanban_card_id_fkey FOREIGN KEY (kanban_card_id) REFERENCES public.kanban_card(id) ON DELETE CASCADE;


--
-- Name: kanban_tags_applies kanban_tags_applies_kanban_tag_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.kanban_tags_applies
    ADD CONSTRAINT kanban_tags_applies_kanban_tag_id_fkey FOREIGN KEY (kanban_tag_id) REFERENCES public.kanban_tag(id) ON DELETE CASCADE;


--
-- Name: moderation_log moderation_log_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.moderation_log
    ADD CONSTRAINT moderation_log_actor_id_fkey FOREIGN KEY (actor_id) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: notification_settings notification_settings_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notification_settings
    ADD CONSTRAINT notification_settings_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: notifications notifications_type_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_type_fkey FOREIGN KEY (type) REFERENCES public.notification_type(type);


--
-- Name: notifications notifications_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notifications
    ADD CONSTRAINT notifications_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: platform_roles platform_roles_granted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_roles
    ADD CONSTRAINT platform_roles_granted_by_fkey FOREIGN KEY (granted_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: platform_roles platform_roles_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.platform_roles
    ADD CONSTRAINT platform_roles_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: project_extension project_extension_extension_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_extension
    ADD CONSTRAINT project_extension_extension_id_fkey FOREIGN KEY (extension_id) REFERENCES public.extension(id) ON DELETE CASCADE;


--
-- Name: project_extension project_extension_installed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_extension
    ADD CONSTRAINT project_extension_installed_by_fkey FOREIGN KEY (installed_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: project_extension project_extension_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_extension
    ADD CONSTRAINT project_extension_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: project_extension project_extension_version_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_extension
    ADD CONSTRAINT project_extension_version_id_fkey FOREIGN KEY (version_id) REFERENCES public.extension_version(id) ON DELETE CASCADE;


--
-- Name: project_invitations project_invitations_invitation_status_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_invitations
    ADD CONSTRAINT project_invitations_invitation_status_id_fkey FOREIGN KEY (invitation_status_id) REFERENCES public.invitation_status(id);


--
-- Name: project_invitations project_invitations_invitee_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_invitations
    ADD CONSTRAINT project_invitations_invitee_user_id_fkey FOREIGN KEY (invitee_user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: project_invitations project_invitations_inviter_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_invitations
    ADD CONSTRAINT project_invitations_inviter_id_fkey FOREIGN KEY (inviter_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: project_invitations project_invitations_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_invitations
    ADD CONSTRAINT project_invitations_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: project_participants project_participants_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_participants
    ADD CONSTRAINT project_participants_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: project_participants project_participants_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_participants
    ADD CONSTRAINT project_participants_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- Name: project_roles project_roles_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_roles
    ADD CONSTRAINT project_roles_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: project_storage project_storage_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.project_storage
    ADD CONSTRAINT project_storage_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: roadmap_task roadmap_task_task_id_type_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.roadmap_task
    ADD CONSTRAINT roadmap_task_task_id_type_fkey FOREIGN KEY (task_id, type) REFERENCES public.task(id, type) ON DELETE CASCADE;


--
-- Name: role_access_rights role_access_rights_access_right_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_access_rights
    ADD CONSTRAINT role_access_rights_access_right_id_fkey FOREIGN KEY (access_right_id) REFERENCES public.access_rights(id) ON DELETE CASCADE;


--
-- Name: role_access_rights role_access_rights_project_role_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.role_access_rights
    ADD CONSTRAINT role_access_rights_project_role_id_fkey FOREIGN KEY (project_role_id) REFERENCES public.project_roles(id) ON DELETE CASCADE;


--
-- Name: storage_files storage_files_project_storage_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storage_files
    ADD CONSTRAINT storage_files_project_storage_id_fkey FOREIGN KEY (project_storage_id) REFERENCES public.project_storage(id) ON DELETE CASCADE;


--
-- Name: storage_files storage_files_resource_type_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storage_files
    ADD CONSTRAINT storage_files_resource_type_fkey FOREIGN KEY (resource_type) REFERENCES public.storage_resource_type(type);


--
-- Name: storage_files storage_files_uploaded_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storage_files
    ADD CONSTRAINT storage_files_uploaded_by_fkey FOREIGN KEY (uploaded_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: storage_role_visibility storage_role_visibility_project_role_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storage_role_visibility
    ADD CONSTRAINT storage_role_visibility_project_role_id_project_id_fkey FOREIGN KEY (project_role_id, project_id) REFERENCES public.project_roles(id, project_id) ON DELETE CASCADE;


--
-- Name: storage_role_visibility storage_role_visibility_project_storage_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.storage_role_visibility
    ADD CONSTRAINT storage_role_visibility_project_storage_id_project_id_fkey FOREIGN KEY (project_storage_id, project_id) REFERENCES public.project_storage(id, project_id) ON DELETE CASCADE;


--
-- Name: task task_parent_roadmap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task
    ADD CONSTRAINT task_parent_roadmap_id_fkey FOREIGN KEY (parent_roadmap_id) REFERENCES public.task(id) ON DELETE CASCADE;


--
-- Name: task task_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task
    ADD CONSTRAINT task_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: task_role_visibility task_role_visibility_project_role_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_role_visibility
    ADD CONSTRAINT task_role_visibility_project_role_id_project_id_fkey FOREIGN KEY (project_role_id, project_id) REFERENCES public.project_roles(id, project_id) ON DELETE CASCADE;


--
-- Name: task_role_visibility task_role_visibility_task_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_role_visibility
    ADD CONSTRAINT task_role_visibility_task_id_project_id_fkey FOREIGN KEY (task_id, project_id) REFERENCES public.task(id, project_id) ON DELETE CASCADE;


--
-- Name: task_shift task_shift_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_shift
    ADD CONSTRAINT task_shift_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: task_shift_item task_shift_item_shift_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_shift_item
    ADD CONSTRAINT task_shift_item_shift_id_fkey FOREIGN KEY (shift_id) REFERENCES public.task_shift(id) ON DELETE CASCADE;


--
-- Name: task_shift_item task_shift_item_task_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_shift_item
    ADD CONSTRAINT task_shift_item_task_id_fkey FOREIGN KEY (task_id) REFERENCES public.task(id) ON DELETE SET NULL;


--
-- Name: task_shift task_shift_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_shift
    ADD CONSTRAINT task_shift_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: task_shift task_shift_reverted_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_shift
    ADD CONSTRAINT task_shift_reverted_by_fkey FOREIGN KEY (reverted_by) REFERENCES public.users(id) ON DELETE SET NULL;


--
-- Name: task_shift task_shift_roadmap_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_shift
    ADD CONSTRAINT task_shift_roadmap_id_fkey FOREIGN KEY (roadmap_id) REFERENCES public.task(id) ON DELETE SET NULL;


--
-- Name: task task_status_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task
    ADD CONSTRAINT task_status_id_fkey FOREIGN KEY (status_id) REFERENCES public.task_status(id);


--
-- Name: task_tag_applies task_tag_applies_task_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_tag_applies
    ADD CONSTRAINT task_tag_applies_task_id_project_id_fkey FOREIGN KEY (task_id, project_id) REFERENCES public.task(id, project_id) ON DELETE CASCADE;


--
-- Name: task_tag_applies task_tag_applies_task_tag_id_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_tag_applies
    ADD CONSTRAINT task_tag_applies_task_tag_id_project_id_fkey FOREIGN KEY (task_tag_id, project_id) REFERENCES public.task_tag(id, project_id) ON DELETE CASCADE;


--
-- Name: task_tag task_tag_project_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task_tag
    ADD CONSTRAINT task_tag_project_id_fkey FOREIGN KEY (project_id) REFERENCES public.project(id) ON DELETE CASCADE;


--
-- Name: task task_type_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.task
    ADD CONSTRAINT task_type_fkey FOREIGN KEY (type) REFERENCES public.task_type(type);


--
-- Name: todo_task todo_task_task_id_type_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.todo_task
    ADD CONSTRAINT todo_task_task_id_type_fkey FOREIGN KEY (task_id, type) REFERENCES public.task(id, type) ON DELETE CASCADE;


--
-- Name: user_extension user_extension_extension_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_extension
    ADD CONSTRAINT user_extension_extension_id_fkey FOREIGN KEY (extension_id) REFERENCES public.extension(id) ON DELETE CASCADE;


--
-- Name: user_extension user_extension_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.user_extension
    ADD CONSTRAINT user_extension_user_id_fkey FOREIGN KEY (user_id) REFERENCES public.users(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

\unrestrict zeIML2fipvXiu4FxtgET6mQEfTudLZJehjUuwfNSCWtlAYFQl4FBCDpUa5mAIVZ

