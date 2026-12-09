create table public.workspaces (
  id text primary key default gen_random_uuid()::text,
  profile_id text not null,
  title text not null,
  description text not null default '',
  theme_preset text not null default 'soft',
  low_stimulation_mode boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index workspaces_profile_id_idx on public.workspaces (profile_id);
create index workspaces_updated_at_idx on public.workspaces (updated_at desc);

create table public.spatial_nodes (
  id text primary key default gen_random_uuid()::text,
  profile_id text not null,
  workspace_id text not null references public.workspaces (id) on delete cascade,
  type text not null check (type in ('lecture_chunk', 'task_microstep', 'schedule_block', 'voice_note', 'concept')),
  title text not null,
  content text not null default '',
  summary text not null default '',
  x double precision not null default 0,
  y double precision not null default 0,
  width double precision not null default 280,
  height double precision not null default 180,
  color_token text not null default 'lavender',
  energy_level text not null check (energy_level in ('low', 'medium', 'high')),
  status text not null check (status in ('unprocessed', 'active', 'completed', 'parked')),
  order_index integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index spatial_nodes_profile_id_idx on public.spatial_nodes (profile_id);
create index spatial_nodes_workspace_id_idx on public.spatial_nodes (workspace_id);

create table public.connections (
  id text primary key default gen_random_uuid()::text,
  profile_id text not null,
  workspace_id text not null references public.workspaces (id) on delete cascade,
  source_node_id text not null references public.spatial_nodes (id) on delete cascade,
  target_node_id text not null references public.spatial_nodes (id) on delete cascade,
  relation_label text not null default 'related idea',
  created_at timestamptz not null default now(),
  check (source_node_id <> target_node_id)
);

create index connections_profile_id_idx on public.connections (profile_id);
create index connections_workspace_id_idx on public.connections (workspace_id);
create index connections_source_node_id_idx on public.connections (source_node_id);
create index connections_target_node_id_idx on public.connections (target_node_id);

create table public.biometric_readings (
  id text primary key default gen_random_uuid()::text,
  profile_id text not null,
  workspace_id text not null references public.workspaces (id) on delete cascade,
  source text not null check (source in ('self_report', 'simulated', 'wearable_ble')),
  heart_rate double precision,
  hrv double precision,
  stress_score double precision,
  cognitive_load_level text not null check (cognitive_load_level in ('calm', 'focused', 'high_load', 'low_energy')),
  recorded_at timestamptz not null default now()
);

create index biometric_readings_profile_id_idx on public.biometric_readings (profile_id);
create index biometric_readings_workspace_id_idx on public.biometric_readings (workspace_id);

create table public.preferences (
  profile_id text primary key,
  narrator_rate double precision not null default 0.95,
  narrator_pitch double precision not null default 1,
  narrator_voice text not null default 'default',
  narrator_highlight boolean not null default true,
  font_family text not null default 'system' check (font_family in ('system', 'humanist', 'serif')),
  line_spacing double precision not null default 1.65,
  letter_spacing double precision not null default 0,
  dyslexia_friendly boolean not null default false,
  voice_commands_enabled boolean not null default true,
  camera_mode text not null default 'off' check (camera_mode in ('off', 'local_only', 'simulated')),
  biometrics_mode text not null default 'off' check (biometrics_mode in ('off', 'bluetooth', 'simulated')),
  gesture_sensitivity double precision not null default 0.5,
  sensory_palette text not null default 'soft',
  font_scale double precision not null default 1,
  updated_at timestamptz not null default now()
);

create table public.study_sessions (
  id text primary key default gen_random_uuid()::text,
  profile_id text not null,
  workspace_id text not null references public.workspaces (id) on delete cascade,
  mode text not null,
  started_at timestamptz not null default now(),
  ended_at timestamptz
);

create index study_sessions_profile_id_idx on public.study_sessions (profile_id);
create index study_sessions_workspace_id_idx on public.study_sessions (workspace_id);

create table public.session_checkpoints (
  profile_id text not null,
  session_id text not null references public.study_sessions (id) on delete cascade,
  checkpoint_index integer not null check (checkpoint_index >= 0),
  snapshot jsonb not null,
  created_at timestamptz not null default now(),
  primary key (session_id, checkpoint_index)
);

create index session_checkpoints_profile_id_idx on public.session_checkpoints (profile_id);
create index session_checkpoints_session_id_idx on public.session_checkpoints (session_id);

create table public.telemetry_events (
  id text primary key default gen_random_uuid()::text,
  profile_id text not null,
  workspace_id text references public.workspaces (id) on delete cascade,
  event_type text not null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index telemetry_events_profile_id_idx on public.telemetry_events (profile_id);
create index telemetry_events_workspace_id_idx on public.telemetry_events (workspace_id);

grant select, insert, update, delete on table
  public.workspaces,
  public.spatial_nodes,
  public.connections,
  public.biometric_readings,
  public.preferences,
  public.study_sessions,
  public.session_checkpoints,
  public.telemetry_events
to anon;

alter table public.workspaces enable row level security;
-- Temporary policies: open to anyone with the project URL; replace once authentication exists.
create policy "temporary anon access" on public.workspaces for all to anon using (true) with check (true);

alter table public.spatial_nodes enable row level security;
-- Temporary policies: open to anyone with the project URL; replace once authentication exists.
create policy "temporary anon access" on public.spatial_nodes for all to anon using (true) with check (true);

alter table public.connections enable row level security;
-- Temporary policies: open to anyone with the project URL; replace once authentication exists.
create policy "temporary anon access" on public.connections for all to anon using (true) with check (true);

alter table public.biometric_readings enable row level security;
-- Temporary policies: open to anyone with the project URL; replace once authentication exists.
create policy "temporary anon access" on public.biometric_readings for all to anon using (true) with check (true);

alter table public.preferences enable row level security;
-- Temporary policies: open to anyone with the project URL; replace once authentication exists.
create policy "temporary anon access" on public.preferences for all to anon using (true) with check (true);

alter table public.study_sessions enable row level security;
-- Temporary policies: open to anyone with the project URL; replace once authentication exists.
create policy "temporary anon access" on public.study_sessions for all to anon using (true) with check (true);

alter table public.session_checkpoints enable row level security;
-- Temporary policies: open to anyone with the project URL; replace once authentication exists.
create policy "temporary anon access" on public.session_checkpoints for all to anon using (true) with check (true);

alter table public.telemetry_events enable row level security;
-- Temporary policies: open to anyone with the project URL; replace once authentication exists.
create policy "temporary anon access" on public.telemetry_events for all to anon using (true) with check (true);
