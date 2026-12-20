-- =====================================================================
-- Sistema PCD Eventos — v1.3.0: reforços no banco
-- Rodar no SQL Editor do Supabase DEPOIS do 005 (pode rodar mais de uma vez).
--   1. Senha provisória: quem ainda não trocou não lê nem grava nada.
--   2. salvar_pessoa: cadastro + inscrições numa transação só.
--   3. CPF único no banco.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. Senha provisória cobrada pelo banco
-- ---------------------------------------------------------------------
-- Enquanto trocar_senha = true, meu_papel() devolve null: o RLS e as funções
-- (conferência, abadá, cadastros) recusam tudo até a senha ser trocada.
create or replace function public.meu_papel() returns text
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid() and ativo and not trocar_senha
$$;

-- A marca só sai quando a senha muda de verdade no Supabase Auth
create or replace function public.tg_senha_trocada() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    update public.profiles set trocar_senha = false where id = new.id and trocar_senha;
  end if;
  return new;
end $$;
drop trigger if exists pcd_senha_trocada on auth.users;
create trigger pcd_senha_trocada after update of encrypted_password on auth.users
  for each row execute function public.tg_senha_trocada();

-- senha_alterada() continua existindo para versões antigas do app, mas não
-- tira mais a marca sozinha (antes bastava chamá-la para pular a troca).
create or replace function public.senha_alterada() returns void
language sql security definer set search_path = public as $$
  select null::void
$$;

-- ---------------------------------------------------------------------
-- 2. Salvar cadastro + inscrições numa transação só
-- ---------------------------------------------------------------------
-- security invoker: valem as mesmas regras de RLS (só admin/user gravam).
-- Se qualquer parte falhar, nada fica gravado pela metade.
create or replace function public.salvar_pessoa(p_pessoa jsonb, p_eventos text[], p_novo boolean)
returns jsonb
language plpgsql security invoker set search_path = public as $$
declare
  v_id     text := nullif(p_pessoa->>'id', '');
  v_pessoa public.pessoas;
begin
  if not public.is_staff() then raise exception 'sem permissão'; end if;
  if v_id is null then raise exception 'cadastro sem id'; end if;
  p_eventos := coalesce(p_eventos, '{}');

  if p_novo then
    insert into pessoas (id, nome, cpf, telefone, email, tipo_deficiencia, cid, status,
                         acompanhante, cpf_acompanhante, observacoes, foto_path, documentos, drive_pasta_id)
    values (v_id, p_pessoa->>'nome', p_pessoa->>'cpf', p_pessoa->>'telefone', p_pessoa->>'email',
            p_pessoa->>'tipo_deficiencia', p_pessoa->>'cid', coalesce(p_pessoa->>'status', 'ativo'),
            p_pessoa->>'acompanhante', p_pessoa->>'cpf_acompanhante', p_pessoa->>'observacoes',
            p_pessoa->>'foto_path', coalesce(p_pessoa->'documentos', '[]'::jsonb), p_pessoa->>'drive_pasta_id')
    returning * into v_pessoa;
  else
    update pessoas set
      nome = p_pessoa->>'nome', cpf = p_pessoa->>'cpf', telefone = p_pessoa->>'telefone',
      email = p_pessoa->>'email', tipo_deficiencia = p_pessoa->>'tipo_deficiencia', cid = p_pessoa->>'cid',
      status = coalesce(p_pessoa->>'status', 'ativo'), acompanhante = p_pessoa->>'acompanhante',
      cpf_acompanhante = p_pessoa->>'cpf_acompanhante', observacoes = p_pessoa->>'observacoes',
      foto_path = p_pessoa->>'foto_path', documentos = coalesce(p_pessoa->'documentos', '[]'::jsonb),
      drive_pasta_id = p_pessoa->>'drive_pasta_id'
    where id = v_id
    returning * into v_pessoa;
    if v_pessoa.id is null then raise exception 'cadastro não encontrado'; end if;
  end if;

  -- inscrever / reativar
  insert into inscricoes (pessoa_id, evento_id, status)
    select v_id, ev, 'ativa' from unnest(p_eventos) as ev
  on conflict (pessoa_id, evento_id) do update
    set status = 'ativa', motivo_cancelamento = null, cancelado_em = null
    where inscricoes.status <> 'ativa';

  -- desmarcar (com histórico)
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
revoke execute on function public.salvar_pessoa(jsonb, text[], boolean) from public, anon;
grant  execute on function public.salvar_pessoa(jsonb, text[], boolean) to authenticated;

-- ---------------------------------------------------------------------
-- 3. CPF único (ignora cadastros sem CPF)
-- ---------------------------------------------------------------------
-- Se já houver CPF repetido, o índice não é criado e aparece um aviso.
-- Para ver os repetidos:
--   select cpf_digitos, count(*), string_agg(nome, ' | ') from pessoas
--   where cpf_digitos <> '' group by 1 having count(*) > 1;
-- Junte ou corrija esses cadastros e rode este arquivo de novo.
do $$
declare n integer;
begin
  select count(*) into n from (
    select cpf_digitos from public.pessoas where cpf_digitos <> '' group by 1 having count(*) > 1
  ) d;
  if n > 0 then
    raise notice 'CPF único NÃO criado: % CPF(s) repetido(s). Veja a consulta no comentário acima.', n;
  else
    create unique index if not exists pessoas_cpf_unico on public.pessoas (cpf_digitos) where cpf_digitos <> '';
  end if;
end $$;
