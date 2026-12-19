-- HealthWeb schema (Azure SQL / SQL Server 2022). Synthetic demo data only.
-- Dev reset: set sqlcmd variable ALLOW_RESET=true to drop and recreate.
-- QUOTED_IDENTIFIER must be ON for the persisted computed claims.claim_number and its unique index;
-- legacy sqlcmd (mssql-tools) turns it OFF by default.
SET NOCOUNT ON;
SET QUOTED_IDENTIFIER ON;
GO
IF '$(ALLOW_RESET)' = 'true'
BEGIN
  IF OBJECT_ID('dbo.claims') IS NOT NULL DROP TABLE dbo.claims;
  IF OBJECT_ID('dbo.appointments') IS NOT NULL DROP TABLE dbo.appointments;
  IF OBJECT_ID('dbo.chat_messages') IS NOT NULL DROP TABLE dbo.chat_messages;
  IF OBJECT_ID('dbo.chat_sessions') IS NOT NULL DROP TABLE dbo.chat_sessions;
  IF OBJECT_ID('dbo.enrollments') IS NOT NULL DROP TABLE dbo.enrollments;
  IF OBJECT_ID('dbo.wellness_programs') IS NOT NULL DROP TABLE dbo.wellness_programs;
  IF OBJECT_ID('dbo.providers') IS NOT NULL DROP TABLE dbo.providers;
  IF OBJECT_ID('dbo.zip_codes') IS NOT NULL DROP TABLE dbo.zip_codes;
  IF OBJECT_ID('dbo.credentials') IS NOT NULL DROP TABLE dbo.credentials;
  IF OBJECT_ID('dbo.members') IS NOT NULL DROP TABLE dbo.members;
  IF OBJECT_ID('dbo.plans') IS NOT NULL DROP TABLE dbo.plans;
END
GO

IF OBJECT_ID('dbo.plans') IS NULL
CREATE TABLE dbo.plans (
  plan_id            INT            NOT NULL PRIMARY KEY,
  name               NVARCHAR(100)  NOT NULL,
  plan_type          NVARCHAR(10)   NOT NULL,         -- PPO | HMO | EPO
  group_number       NVARCHAR(20)   NOT NULL,
  rx_bin             NVARCHAR(10)   NOT NULL,
  rx_pcn             NVARCHAR(10)   NOT NULL,
  rx_group           NVARCHAR(20)   NOT NULL,
  payer_id           NVARCHAR(10)   NOT NULL,
  copay_primary      INT            NOT NULL,
  copay_specialist   INT            NOT NULL,
  copay_urgent       INT            NOT NULL,
  copay_er           INT            NOT NULL
);
GO
IF OBJECT_ID('dbo.members') IS NULL
CREATE TABLE dbo.members (
  member_id       INT IDENTITY(1,1) PRIMARY KEY,
  member_number   NVARCHAR(20)   NOT NULL UNIQUE,
  plan_id         INT            NOT NULL REFERENCES dbo.plans(plan_id),
  first_name      NVARCHAR(60)   NOT NULL,
  last_name       NVARCHAR(60)   NOT NULL,
  dob             DATE           NOT NULL,
  zip             CHAR(5)        NOT NULL,
  effective_date  DATE           NOT NULL,
  created_at      DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME()
);
GO
-- Optional contact phone, editable from the profile page. Added after launch, so ALTER for existing databases.
IF COL_LENGTH('dbo.members', 'phone') IS NULL
ALTER TABLE dbo.members ADD phone NVARCHAR(20) NULL;
GO
IF OBJECT_ID('dbo.credentials') IS NULL
CREATE TABLE dbo.credentials (
  member_id      INT            NOT NULL PRIMARY KEY REFERENCES dbo.members(member_id),
  email          NVARCHAR(200)  NOT NULL,
  password_hash  NVARCHAR(200)  NOT NULL,   -- pbkdf2$sha256$100000$<saltB64>$<hashB64>
  created_at     DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='UX_credentials_email')
CREATE UNIQUE INDEX UX_credentials_email ON dbo.credentials(email);
GO
IF OBJECT_ID('dbo.zip_codes') IS NULL
CREATE TABLE dbo.zip_codes (
  zip        CHAR(5)       NOT NULL PRIMARY KEY,
  city       NVARCHAR(80)  NOT NULL,
  state      CHAR(2)       NOT NULL,
  latitude   FLOAT         NOT NULL,
  longitude  FLOAT         NOT NULL
);
GO
IF OBJECT_ID('dbo.providers') IS NULL
CREATE TABLE dbo.providers (
  provider_id           INT IDENTITY(1,1) PRIMARY KEY,
  type                  NVARCHAR(10)   NOT NULL,   -- medical | dentist | vision | pharmacy
  name                  NVARCHAR(150)  NOT NULL,
  practice_name         NVARCHAR(150)  NOT NULL,
  specialty             NVARCHAR(80)   NOT NULL,
  address               NVARCHAR(150)  NOT NULL,
  city                  NVARCHAR(80)   NOT NULL,
  state                 CHAR(2)        NOT NULL,
  zip                   CHAR(5)        NOT NULL,
  phone                 NVARCHAR(20)   NOT NULL,
  latitude              FLOAT          NOT NULL,
  longitude             FLOAT          NOT NULL,
  accepting_new         BIT            NOT NULL,
  network_tier          NVARCHAR(10)   NOT NULL,
  hours                 NVARCHAR(80)   NOT NULL,
  open_24_hours         BIT            NOT NULL DEFAULT 0,
  CONSTRAINT CK_providers_type CHECK (type IN ('medical','dentist','vision','pharmacy'))
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_providers_type_zip')
CREATE INDEX IX_providers_type_zip ON dbo.providers(type, zip) INCLUDE (name, specialty, latitude, longitude);
GO
IF OBJECT_ID('dbo.wellness_programs') IS NULL
CREATE TABLE dbo.wellness_programs (
  program_id      INT            NOT NULL PRIMARY KEY,
  name            NVARCHAR(120)  NOT NULL,
  category        NVARCHAR(40)   NOT NULL,
  description     NVARCHAR(600)  NOT NULL,
  duration_weeks  INT            NOT NULL,
  reward          NVARCHAR(80)   NULL
);
GO
IF OBJECT_ID('dbo.enrollments') IS NULL
CREATE TABLE dbo.enrollments (
  enrollment_id  INT IDENTITY(1,1) PRIMARY KEY,
  member_id      INT           NOT NULL REFERENCES dbo.members(member_id),
  program_id     INT           NOT NULL REFERENCES dbo.wellness_programs(program_id),
  enrolled_at    DATETIME2     NOT NULL DEFAULT SYSUTCDATETIME(),
  status         NVARCHAR(20)  NOT NULL DEFAULT 'active',
  CONSTRAINT UX_enrollments UNIQUE (member_id, program_id)
);
GO
IF OBJECT_ID('dbo.chat_sessions') IS NULL
CREATE TABLE dbo.chat_sessions (
  session_id   UNIQUEIDENTIFIER NOT NULL PRIMARY KEY DEFAULT NEWID(),
  member_id    INT              NOT NULL REFERENCES dbo.members(member_id),
  created_at   DATETIME2        NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_at   DATETIME2        NOT NULL DEFAULT SYSUTCDATETIME()
);
GO
IF OBJECT_ID('dbo.chat_messages') IS NULL
CREATE TABLE dbo.chat_messages (
  message_id   BIGINT IDENTITY(1,1) PRIMARY KEY,
  session_id   UNIQUEIDENTIFIER NOT NULL REFERENCES dbo.chat_sessions(session_id) ON DELETE CASCADE,
  role         NVARCHAR(12)     NOT NULL,   -- user | assistant
  content      NVARCHAR(MAX)    NOT NULL,   -- JSON array of Anthropic content blocks or plain text
  created_at   DATETIME2        NOT NULL DEFAULT SYSUTCDATETIME()
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_chat_messages_session')
CREATE INDEX IX_chat_messages_session ON dbo.chat_messages(session_id, message_id);
GO
-- Member appointments with in-network providers. starts_at is UTC. One booking per provider per start time
-- and per member per start time; the API turns those unique violations into 409 conflict.
IF OBJECT_ID('dbo.appointments') IS NULL
CREATE TABLE dbo.appointments (
  appointment_id    INT IDENTITY(1,1) PRIMARY KEY,
  member_id         INT            NOT NULL REFERENCES dbo.members(member_id),
  provider_id       INT            NOT NULL REFERENCES dbo.providers(provider_id),
  starts_at         DATETIME2(0)   NOT NULL,
  duration_minutes  INT            NOT NULL DEFAULT 30,
  reason            NVARCHAR(500)  NULL,
  created_at        DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_at        DATETIME2      NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT CK_appointments_duration CHECK (duration_minutes BETWEEN 15 AND 240),
  CONSTRAINT UX_appointments_provider_slot UNIQUE (provider_id, starts_at),
  CONSTRAINT UX_appointments_member_slot UNIQUE (member_id, starts_at)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_appointments_member')
CREATE INDEX IX_appointments_member ON dbo.appointments(member_id, starts_at);
GO
-- Synthetic member claims (demo data, not real adjudication). A member files a claim for a past service,
-- either with an in-network provider (provider_id) or an out-of-network one named in provider_name.
-- New claims start as 'submitted'; seeded claims show the other statuses.
IF OBJECT_ID('dbo.claims') IS NULL
CREATE TABLE dbo.claims (
  claim_id          INT IDENTITY(1,1) PRIMARY KEY,
  -- CLM- plus the id, zero-padded to 7 digits, so a new claim gets its number with no extra round trip.
  claim_number      AS (CONVERT(NVARCHAR(20), N'CLM-' + RIGHT(N'0000000' + CONVERT(NVARCHAR(10), claim_id), 7))) PERSISTED,
  member_id         INT            NOT NULL REFERENCES dbo.members(member_id),
  provider_id       INT            NULL REFERENCES dbo.providers(provider_id),
  provider_name     NVARCHAR(200)  NULL,
  claim_type        NVARCHAR(20)   NOT NULL,
  service_date      DATE           NOT NULL,
  description       NVARCHAR(500)  NOT NULL,
  billed_amount     DECIMAL(10,2)  NOT NULL,
  allowed_amount    DECIMAL(10,2)  NULL,
  member_owes       DECIMAL(10,2)  NULL,
  status            NVARCHAR(20)   NOT NULL DEFAULT N'submitted',
  status_reason     NVARCHAR(200)  NULL,
  submitted_at      DATETIME2(0)   NOT NULL DEFAULT SYSUTCDATETIME(),
  updated_at        DATETIME2(0)   NOT NULL DEFAULT SYSUTCDATETIME(),
  CONSTRAINT UX_claims_number UNIQUE (claim_number),
  CONSTRAINT CK_claims_type CHECK (claim_type IN (N'medical', N'dental', N'vision', N'pharmacy')),
  CONSTRAINT CK_claims_status CHECK (status IN (N'submitted', N'in_review', N'approved', N'denied', N'paid')),
  CONSTRAINT CK_claims_billed CHECK (billed_amount > 0),
  CONSTRAINT CK_claims_provider CHECK (provider_id IS NOT NULL OR provider_name IS NOT NULL)
);
GO
IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name='IX_claims_member')
CREATE INDEX IX_claims_member ON dbo.claims(member_id, service_date DESC);
GO
