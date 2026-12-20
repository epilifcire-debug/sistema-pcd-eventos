-- =====================================================================
-- Sistema PCD Eventos — v1.3.0: leitor só vê o necessário para a conferência
-- Rodar no SQL Editor (uma vez), DEPOIS de publicar a v1.3.0 do app.
--
-- Antes: o leitor (portaria) lia a tabela pessoas inteira (CPF, CID,
-- telefone, e-mail, observações, documentos) de todos os eventos.
-- Agora: a tabela pessoas é só da equipe (admin e user). O leitor recebe,
-- pela função abaixo, só nome, CPF (para a busca), foto e acompanhante das
-- pessoas inscritas em eventos ativos de ontem em diante.
-- =====================================================================

drop policy if exists pessoas_sel on public.pessoas;
create policy pessoas_sel on public.pessoas for select to authenticated using (public.is_staff());

create or replace function public.pessoas_conferencia()
returns table (id text, nome text, cpf text, cpf_digitos text, foto_path text, acompanhante text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_role text := public.meu_papel();
  v_ok   boolean;
begin
  if v_role is null then raise exception 'sem permissão'; end if;
  if v_role = 'leitor' then
    select (acesso_conferidos or acesso_abada) into v_ok from profiles where profiles.id = auth.uid();
    if not coalesce(v_ok, false) then raise exception 'sem acesso à conferência'; end if;
  end if;
  return query
    select distinct p.id, p.nome, p.cpf, p.cpf_digitos, p.foto_path, p.acompanhante
      from pessoas p
      join inscricoes i on i.pessoa_id = p.id
      join eventos e on e.id = i.evento_id
     where e.ativo
       and (e.data is null or e.data >= (now() at time zone 'America/Sao_Paulo')::date - 1)
     order by p.nome;
end $$;

revoke execute on function public.pessoas_conferencia() from public, anon;
grant  execute on function public.pessoas_conferencia() to authenticated;

-- Fotos de perfil: o leitor continua podendo ver (precisa delas na conferência).
-- Documentos no bucket "documentos": só a equipe.
drop policy if exists pcd_storage_sel on storage.objects;
create policy pcd_storage_sel on storage.objects for select to authenticated
  using (
    (bucket_id in ('fotos','eventos') and public.meu_papel() is not null)
    or (bucket_id = 'documentos' and public.is_staff())
  );
