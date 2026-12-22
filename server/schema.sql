-- =====================================================================
-- Sistema PCD Eventos — banco na Shard (Postgres, schema próprio)
-- Roda sozinho a cada inicialização do servidor (pode rodar várias vezes).
-- O search_path já vem apontado para o schema do app (DB_SCHEMA).
-- =====================================================================

create or replace function novo_id() returns text
language sql volatile as $$ select replace(gen_random_uuid()::text, '-', '') $$;

create or replace function tg_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

-- ---------------------------------------------------------------------
-- Usuários (login por usuário ou e-mail; senha com bcrypt)
-- email guarda o login: usuario@pcd.efcsys.com para quem entra sem e-mail
-- ---------------------------------------------------------------------
create table if not exists profiles (
  id                uuid primary key default gen_random_uuid(),
  nome              text not null default '',
  email             text not null,
  role              text not null default 'user' check (role in ('admin','user','leitor')),
  acesso_conferidos boolean not null default true,
  acesso_abada      boolean not null default true,
  ativo             boolean not null default true,
  trocar_senha      boolean not null default false,
  senha_hash        text,
  sessao_ver        integer not null default 1,   -- muda ao trocar senha/desativar: derruba sessões antigas
  created_at        timestamptz not null default now()
);
create unique index if not exists profiles_email_idx on profiles (lower(email));
-- validade da senha provisória (v2.3.0): sem data = vencida, o admin redefine e o sistema gera uma nova
alter table profiles add column if not exists senha_expira_em timestamptz;
-- WhatsApp da conta (v2.4.0): recebe o código para criar ou recuperar a senha
alter table profiles add column if not exists whatsapp text;
-- e-mail opcional da conta (v2.4.0): entra com o usuário OU com este e-mail
alter table profiles add column if not exists email_contato text;
create unique index if not exists profiles_email_contato_idx on profiles (lower(email_contato)) where email_contato is not null;
create table if not exists codigos_senha (
  id          bigint generated always as identity primary key,
  profile_id  uuid not null references profiles(id) on delete cascade,
  codigo_hash text not null,               -- HMAC do código; o código em si nunca fica no banco
  expira_em   timestamptz not null,
  tentativas  integer not null default 0,
  usado       boolean not null default false,
  created_at  timestamptz not null default now()
);
create index if not exists codigos_senha_profile_idx on codigos_senha (profile_id, created_at desc);

-- ---------------------------------------------------------------------
-- Eventos
-- ---------------------------------------------------------------------
create table if not exists eventos (
  id          text primary key default novo_id(),
  nome        text not null,
  data        date,
  local       text,
  descricao   text,
  ativo       boolean not null default true,
  imagem_url  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- Horário do evento ("HH:MM"), usado no lembrete do bot da Agenda
alter table eventos add column if not exists hora text;
drop trigger if exists eventos_upd on eventos;
create trigger eventos_upd before update on eventos for each row execute function tg_updated_at();

-- ---------------------------------------------------------------------
-- Pessoas (cadastro PCD)
-- ---------------------------------------------------------------------
create table if not exists pessoas (
  id                text primary key default novo_id(),
  nome              text not null,
  cpf               text not null,
  cpf_digitos       text generated always as (regexp_replace(cpf, '\D', '', 'g')) stored,
  telefone          text,
  email             text,
  tipo_deficiencia  text,
  cid               text,
  acompanhante      text,
  cpf_acompanhante  text,
  observacoes       text,
  status            text not null default 'ativo' check (status in ('ativo','inativo')),
  foto_path         text,
  documentos        jsonb not null default '[]'::jsonb,
  drive_pasta_id    text,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists pessoas_cpf_idx on pessoas (cpf_digitos);
-- Chave do cadastro: a pessoa quer receber no WhatsApp o aviso de cada pedido de evento (bot da Agenda)
alter table pessoas add column if not exists avisar_whatsapp boolean not null default false;
drop trigger if exists pessoas_upd on pessoas;
create trigger pessoas_upd before update on pessoas for each row execute function tg_updated_at();

-- ---------------------------------------------------------------------
-- Inscrições (pessoa x evento) com conferência e abadá
-- updated_at serve para os outros aparelhos buscarem só o que mudou
-- ---------------------------------------------------------------------
create table if not exists inscricoes (
  id                  bigint generated by default as identity primary key,
  pessoa_id           text not null references pessoas(id) on delete cascade,
  evento_id           text not null references eventos(id) on delete cascade,
  status              text not null default 'ativa' check (status in ('ativa','cancelada')),
  motivo_cancelamento text,
  inscrito_em         timestamptz not null default now(),
  cancelado_em        timestamptz,
  conferido           boolean not null default false,
  conferido_em        timestamptz,
  conferido_por       text,
  abada               boolean not null default false,
  abada_em            timestamptz,
  abada_por           text,
  updated_at          timestamptz not null default now(),
  unique (pessoa_id, evento_id)
);
create index if not exists inscricoes_evento_idx on inscricoes (evento_id);
create index if not exists inscricoes_upd_idx on inscricoes (updated_at);
drop trigger if exists inscricoes_upd on inscricoes;
create trigger inscricoes_upd before update on inscricoes for each row execute function tg_updated_at();

-- ---------------------------------------------------------------------
-- Histórico de cancelamentos
-- ---------------------------------------------------------------------
create table if not exists historico_cancelamento (
  id               text primary key default novo_id(),
  evento_id        text,
  evento_nome      text,
  pessoa_id        text,
  pessoa_nome      text,
  status_anterior  text,
  novo_status      text,
  data_alteracao   timestamptz not null default now(),
  origem           text,
  motivo           text
);

-- ---------------------------------------------------------------------
-- Google Drive (só o servidor lê o token)
-- ---------------------------------------------------------------------
create table if not exists google_config (
  id              int primary key default 1 check (id = 1),
  email           text,
  refresh_token   text,
  root_folder_id  text,
  conectado_em    timestamptz,
  conectado_por   uuid
);
create table if not exists google_oauth_state (
  state      text primary key,
  user_id    uuid,
  expira_em  timestamptz not null default now() + interval '15 minutes'
);

-- ---------------------------------------------------------------------
-- Arquivos (fotos de perfil, documentos antigos e imagens de evento)
-- ---------------------------------------------------------------------
create table if not exists arquivos (
  bucket      text not null check (bucket in ('fotos','documentos','eventos')),
  path        text not null,
  mime        text not null default 'application/octet-stream',
  tamanho     integer not null default 0,
  dados       bytea not null,
  created_at  timestamptz not null default now(),
  primary key (bucket, path)
);

-- ---------------------------------------------------------------------
-- Regras do sistema
-- ---------------------------------------------------------------------

-- Ao desativar um evento, cancela as inscrições ativas (com histórico)
create or replace function tg_evento_desativado() returns trigger language plpgsql as $$
begin
  if old.ativo and not new.ativo then
    insert into historico_cancelamento (evento_id, evento_nome, pessoa_id, pessoa_nome, status_anterior, novo_status, origem, motivo)
      select new.id, new.nome, p.id, p.nome, 'inscrito', 'desmarcado', 'evento_desativado', 'evento_desativado'
      from inscricoes i join pessoas p on p.id = i.pessoa_id
      where i.evento_id = new.id and i.status = 'ativa';
    update inscricoes set status = 'cancelada', motivo_cancelamento = 'evento_desativado', cancelado_em = now()
      where evento_id = new.id and status = 'ativa';
  end if;
  return new;
end $$;
drop trigger if exists evento_desativado on eventos;
create trigger evento_desativado after update of ativo on eventos for each row execute function tg_evento_desativado();

-- Cancela inscrições de eventos que já passaram ou estão inativos
create or replace function cancelar_inscricoes_expiradas() returns integer language plpgsql as $$
declare n integer;
begin
  insert into historico_cancelamento (evento_id, evento_nome, pessoa_id, pessoa_nome, status_anterior, novo_status, origem, motivo)
    select e.id, e.nome, p.id, p.nome, 'inscrito', 'desmarcado', 'automatic_system', 'expired_cancelled_event'
    from inscricoes i join eventos e on e.id = i.evento_id join pessoas p on p.id = i.pessoa_id
    where i.status = 'ativa' and (not e.ativo or e.data < (now() at time zone 'America/Sao_Paulo')::date);
  get diagnostics n = row_count;
  update inscricoes i set status = 'cancelada', motivo_cancelamento = 'expired_cancelled_event', cancelado_em = now()
    from eventos e
    where e.id = i.evento_id and i.status = 'ativa'
      and (not e.ativo or e.data < (now() at time zone 'America/Sao_Paulo')::date);
  return n;
end $$;

-- Horário vindo do aparelho (conferência offline): aceito se não for futuro nem mais velho que 3 dias
create or replace function horario_valido(p_em timestamptz) returns timestamptz language sql stable as $$
  select case when p_em is null or p_em > now() + interval '5 minutes' or p_em < now() - interval '3 days'
              then now() else p_em end
$$;

-- Cadastro + inscrições numa transação só (a permissão é checada no servidor)
create or replace function salvar_pessoa(p_pessoa jsonb, p_eventos text[], p_novo boolean, p_autor uuid)
returns jsonb language plpgsql as $$
declare
  v_id     text := nullif(p_pessoa->>'id', '');
  v_pessoa pessoas;
begin
  if v_id is null then raise exception 'cadastro sem id'; end if;
  p_eventos := coalesce(p_eventos, '{}');

  if p_novo then
    insert into pessoas (id, nome, cpf, telefone, email, tipo_deficiencia, cid, status,
                         acompanhante, cpf_acompanhante, observacoes, foto_path, documentos, drive_pasta_id, avisar_whatsapp, created_by)
    values (v_id, p_pessoa->>'nome', p_pessoa->>'cpf', p_pessoa->>'telefone', p_pessoa->>'email',
            p_pessoa->>'tipo_deficiencia', p_pessoa->>'cid', coalesce(p_pessoa->>'status', 'ativo'),
            p_pessoa->>'acompanhante', p_pessoa->>'cpf_acompanhante', p_pessoa->>'observacoes',
            p_pessoa->>'foto_path', coalesce(p_pessoa->'documentos', '[]'::jsonb), p_pessoa->>'drive_pasta_id',
            coalesce((p_pessoa->>'avisar_whatsapp')::boolean, false), p_autor)
    returning * into v_pessoa;
  else
    update pessoas set
      nome = p_pessoa->>'nome', cpf = p_pessoa->>'cpf', telefone = p_pessoa->>'telefone',
      email = p_pessoa->>'email', tipo_deficiencia = p_pessoa->>'tipo_deficiencia', cid = p_pessoa->>'cid',
      status = coalesce(p_pessoa->>'status', 'ativo'), acompanhante = p_pessoa->>'acompanhante',
      cpf_acompanhante = p_pessoa->>'cpf_acompanhante', observacoes = p_pessoa->>'observacoes',
      foto_path = p_pessoa->>'foto_path', documentos = coalesce(p_pessoa->'documentos', '[]'::jsonb),
      drive_pasta_id = p_pessoa->>'drive_pasta_id',
      avisar_whatsapp = coalesce((p_pessoa->>'avisar_whatsapp')::boolean, avisar_whatsapp)
    where id = v_id
    returning * into v_pessoa;
    if v_pessoa.id is null then raise exception 'cadastro não encontrado'; end if;
  end if;

  insert into inscricoes (pessoa_id, evento_id, status)
    select v_id, ev, 'ativa' from unnest(p_eventos) as ev
  on conflict (pessoa_id, evento_id) do update
    set status = 'ativa', motivo_cancelamento = null, cancelado_em = null
    where inscricoes.status <> 'ativa';

  insert into historico_cancelamento (evento_id, evento_nome, pessoa_id, pessoa_nome, status_anterior, novo_status, origem, motivo)
    select i.evento_id, e.nome, v_id, v_pessoa.nome, 'inscrito', 'desmarcado', 'manual', 'manual'
    from inscricoes i left join eventos e on e.id = i.evento_id
    where i.pessoa_id = v_id and i.status = 'ativa' and not (i.evento_id = any(p_eventos));
  update inscricoes set status = 'cancelada', motivo_cancelamento = 'manual', cancelado_em = now()
    where pessoa_id = v_id and status = 'ativa' and not (evento_id = any(p_eventos));

  return jsonb_build_object(
    'pessoa', to_jsonb(v_pessoa),
    'inscricoes', coalesce((select jsonb_agg(to_jsonb(i)) from inscricoes i where i.pessoa_id = v_id), '[]'::jsonb)
  );
end $$;

-- CPF único (ignora cadastros sem CPF). Se já houver repetido, só avisa no log.
do $$
declare n integer;
begin
  if not exists (select 1 from pg_indexes where indexname = 'pessoas_cpf_unico' and schemaname = current_schema()) then
    select count(*) into n from (
      select cpf_digitos from pessoas where cpf_digitos <> '' group by 1 having count(*) > 1
    ) d;
    if n > 0 then
      raise notice 'CPF único NÃO criado: % CPF(s) repetido(s).', n;
    else
      create unique index pessoas_cpf_unico on pessoas (cpf_digitos) where cpf_digitos <> '';
    end if;
  end if;
end $$;
