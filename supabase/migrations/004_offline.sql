-- =====================================================================
-- Sistema PCD Eventos — conferência offline
-- As marcações feitas sem internet sobem depois com o horário real (p_em).
-- Rodar no SQL Editor (uma vez).
-- =====================================================================

drop function if exists public.marcar_conferido(text, text, boolean);
drop function if exists public.marcar_abada(text, text, boolean);

-- Horário vindo do aparelho: aceito se não for futuro nem mais antigo que 3 dias
create or replace function public.horario_valido(p_em timestamptz) returns timestamptz
language sql stable as $$
  select case when p_em is null or p_em > now() + interval '5 minutes' or p_em < now() - interval '3 days'
              then now() else p_em end
$$;

create or replace function public.marcar_conferido(p_pessoa text, p_evento text, p_valor boolean, p_em timestamptz default null)
returns public.inscricoes
language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.meu_papel();
  v_nome text;
  v_ok   boolean;
  r      public.inscricoes;
begin
  select nome, acesso_conferidos into v_nome, v_ok from profiles where id = auth.uid();
  if v_role is null then raise exception 'sem permissão'; end if;
  if v_role = 'leitor' and not v_ok then raise exception 'sem acesso à conferência'; end if;
  if v_role = 'leitor' and not p_valor then raise exception 'leitor não pode desfazer conferência'; end if;

  if p_valor then
    -- se já estava conferido, fica o primeiro horário
    update inscricoes set conferido = true,
           conferido_em  = coalesce(conferido_em, public.horario_valido(p_em)),
           conferido_por = coalesce(conferido_por, nullif(v_nome, ''))
     where pessoa_id = p_pessoa and evento_id = p_evento
     returning * into r;
  else
    update inscricoes set conferido = false, conferido_em = null, conferido_por = null
     where pessoa_id = p_pessoa and evento_id = p_evento
     returning * into r;
  end if;
  if r.id is null then raise exception 'pessoa não inscrita neste evento'; end if;
  return r;
end $$;

create or replace function public.marcar_abada(p_pessoa text, p_evento text, p_valor boolean, p_em timestamptz default null)
returns public.inscricoes
language plpgsql security definer set search_path = public as $$
declare
  v_role text := public.meu_papel();
  v_nome text;
  v_ok   boolean;
  r      public.inscricoes;
begin
  select nome, acesso_abada into v_nome, v_ok from profiles where id = auth.uid();
  if v_role is null then raise exception 'sem permissão'; end if;
  if v_role = 'leitor' and not v_ok then raise exception 'sem acesso à retirada de abadá'; end if;
  if v_role = 'leitor' and not p_valor then raise exception 'leitor não pode desfazer retirada'; end if;

  if p_valor then
    update inscricoes set abada = true,
           abada_em  = coalesce(abada_em, public.horario_valido(p_em)),
           abada_por = coalesce(abada_por, nullif(v_nome, ''))
     where pessoa_id = p_pessoa and evento_id = p_evento
     returning * into r;
  else
    update inscricoes set abada = false, abada_em = null, abada_por = null
     where pessoa_id = p_pessoa and evento_id = p_evento
     returning * into r;
  end if;
  if r.id is null then raise exception 'pessoa não inscrita neste evento'; end if;
  return r;
end $$;

revoke execute on function public.marcar_conferido(text,text,boolean,timestamptz) from public, anon;
revoke execute on function public.marcar_abada(text,text,boolean,timestamptz)     from public, anon;
grant  execute on function public.marcar_conferido(text,text,boolean,timestamptz) to authenticated;
grant  execute on function public.marcar_abada(text,text,boolean,timestamptz)     to authenticated;
