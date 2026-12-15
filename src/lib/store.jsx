import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { supabase, buscarTudo } from './supabase'
import { hojeSP } from './utils'
import { driveStatus } from './drive'
import { listarPacotes, baixarPacote, marcarOffline, aplicarNoPacote, salvarPacote, sincronizar, contarFila, apagarTudo } from './offline'

const PERFIL = 'pcd_perfil'
const lerPerfilSalvo = () => { try { return JSON.parse(localStorage.getItem(PERFIL)) } catch { return null } }
// existe login do Supabase guardado neste aparelho?
const temLoginSalvo = () => { try { return Object.keys(localStorage).some((k) => k.startsWith('sb-') && k.endsWith('-auth-token')) } catch { return false } }

const Ctx = createContext(null)
export const useApp = () => useContext(Ctx)

// Motivos de cancelamento que ainda contam como "cadastrado" nos relatórios
// (só a remoção manual tira a pessoa da lista do evento)
export const contaNoEvento = (i) => i.status === 'ativa' || (i.motivo_cancelamento && i.motivo_cancelamento !== 'manual')

export function AppProvider({ children }) {
  const [session, setSession] = useState(undefined)
  const [profile, setProfile] = useState(null)
  const [eventos, setEventos] = useState([])
  const [pessoas, setPessoas] = useState([])
  const [inscricoes, setInscricoes] = useState([])
  const [carregando, setCarregando] = useState(false)
  const [dadosProntos, setDadosProntos] = useState(false) // 1ª carga terminou: libera a cortina do login
  const [toast, setToast] = useState(null)
  const [recuperacao, setRecuperacao] = useState(false)
  const [drive, setDrive] = useState({ conectado: false })
  const carregarDrive = useCallback(async () => setDrive(await driveStatus()), [])
  const [online, setOnline] = useState(() => navigator.onLine)
  const [pacotes, setPacotes] = useState([])
  const [pendentes, setPendentes] = useState(0)
  const [virar, setVirar] = useState(null) // transição do login: null | 'saindo' (login na tela esperando a cortina)
  const toastTimer = useRef(null)

  const avisar = useCallback((msg, tipo = 'ok') => {
    setToast({ msg, tipo })
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3500)
  }, [])

  // ---------- Sessão ----------
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      // sem internet: entra com o login e o perfil guardados no aparelho
      const salvo = lerPerfilSalvo()
      if (!data.session && !navigator.onLine && salvo && temLoginSalvo()) setSession({ user: { id: salvo.id }, offline: true })
      else setSession(data.session)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((ev, s) => {
      setSession(s)
      if (ev === 'PASSWORD_RECOVERY') setRecuperacao(true)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const carregarPerfil = useCallback(async () => {
    if (!session) return setProfile(null)
    const { data, error } = await supabase.from('profiles').select('*').eq('id', session.user.id).maybeSingle()
    const salvo = lerPerfilSalvo()
    if (error && salvo?.id === session.user.id) return setProfile(salvo) // sem internet
    if (data) try { localStorage.setItem(PERFIL, JSON.stringify(data)) } catch { /* sem storage */ }
    setProfile(data || { semPerfil: true })
  }, [session])
  useEffect(() => { carregarPerfil() }, [carregarPerfil])

  // ---------- Dados ----------
  // leitor (portaria) recebe só os dados da conferência (nome, CPF, foto, acompanhante)
  const papelRef = useRef(null)
  papelRef.current = profile?.role
  const carregarPessoas = useCallback(async () => {
    if (papelRef.current !== 'leitor') return buscarTudo('pessoas', '*', 'nome')
    const { data, error } = await supabase.rpc('pessoas_conferencia')
    if (!error) return data || []
    // banco ainda sem o SQL 005: segue o caminho antigo
    if (error.code === 'PGRST202' || /could not find the function/i.test(error.message)) return buscarTudo('pessoas', '*', 'nome')
    throw error
  }, [])

  const recarregar = useCallback(async () => {
    setCarregando(true)
    try {
      const [ev, pe, ins] = await Promise.all([
        buscarTudo('eventos', '*', 'created_at'),
        carregarPessoas(),
        buscarTudo('inscricoes', '*', 'id'),
      ])
      setEventos(ev.reverse())
      setPessoas(pe)
      setInscricoes(ins)
    } catch (e) {
      if (navigator.onLine) avisar('Erro ao carregar dados: ' + e.message, 'erro')
    } finally {
      setCarregando(false)
      setDadosProntos(true)
    }
  }, [avisar, carregarPessoas])

  useEffect(() => {
    if (!profile || profile.semPerfil || !profile.ativo) return
    // limpeza de inscrições expiradas (equivalente ao cancelarInscricoesExpiradas do sistema antigo)
    supabase.rpc('cancelar_inscricoes_expiradas').then(() => recarregar())
    carregarDrive()

    // tempo real: conferências/retiradas feitas em outros aparelhos
    const canal = supabase
      .channel('inscricoes')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'inscricoes' }, (p) => {
        setInscricoes((atual) => {
          if (p.eventType === 'DELETE') return atual.filter((i) => i.id !== p.old.id)
          const idx = atual.findIndex((i) => i.id === p.new.id)
          if (idx === -1) return [...atual, p.new]
          const copia = atual.slice()
          copia[idx] = p.new
          return copia
        })
      })
      .subscribe()
    return () => { supabase.removeChannel(canal) }
  }, [profile, recarregar, carregarDrive])

  const aplicarInscricao = (r) =>
    setInscricoes((atual) => {
      const idx = atual.findIndex((i) => i.id === r.id)
      if (idx === -1) return [...atual, r]
      const c = atual.slice()
      c[idx] = r
      return c
    })

  // ---------- Offline ----------
  const atualizarPendentes = useCallback(() => contarFila().then(setPendentes).catch(() => {}), [])
  useEffect(() => {
    listarPacotes().then(setPacotes).catch(() => {})
    atualizarPendentes()
  }, [atualizarPendentes])

  const sincronizarFila = useCallback(async () => {
    const { enviados, recusados } = await sincronizar(async (it) => {
      const { error } = await supabase.rpc(it.tipo === 'abada' ? 'marcar_abada' : 'marcar_conferido',
        { p_pessoa: it.pessoa_id, p_evento: it.evento_id, p_valor: it.valor, p_em: it.em })
      if (error) throw new Error(error.message)
    })
    const faltam = await contarFila().catch(() => 1)
    await atualizarPendentes()
    if (!faltam) { // tudo enviado: tira o "aguardando envio" das cópias offline
      const limpos = (await listarPacotes()).map((p) => ({ ...p, inscricoes: p.inscricoes.map(({ pendente, ...i }) => i) }))
      await Promise.all(limpos.map(salvarPacote))
      setPacotes(limpos)
    }
    if (enviados) { avisar(`${enviados} marcação(ões) offline enviada(s)`); recarregar() }
    if (recusados.length) avisar(`${recusados.length} marcação(ões) recusada(s): ${recusados[0]}`, 'erro')
  }, [atualizarPendentes, avisar, recarregar])

  // trava: o evento "online" e a mudança de estado chamam juntos; sem ela a fila sairia duas vezes
  const sincronizando = useRef(false)
  const sincronizarAgora = useCallback(async () => {
    if (!navigator.onLine || sincronizando.current) return
    sincronizando.current = true
    try {
      await sincronizarFila()
    } finally {
      sincronizando.current = false
    }
  }, [sincronizarFila])

  useEffect(() => {
    const on = () => { setOnline(true); sincronizarAgora() }
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [sincronizarAgora])
  useEffect(() => { if (profile && !profile.semPerfil && online) sincronizarAgora() }, [profile, online, sincronizarAgora])

  // sem internet, as telas de conferência usam os pacotes baixados
  const usarPacotes = !online && pacotes.length > 0
  const evEf = useMemo(() => (usarPacotes ? pacotes.map((p) => p.evento) : eventos), [usarPacotes, pacotes, eventos])
  const peEf = useMemo(() => (usarPacotes ? pacotes.flatMap((p) => p.pessoas) : pessoas), [usarPacotes, pacotes, pessoas])
  const inEf = useMemo(() => (usarPacotes ? pacotes.flatMap((p) => p.inscricoes) : inscricoes), [usarPacotes, pacotes, inscricoes])

  async function baixarOffline(eventoId, aoProgredir) {
    const evento = eventos.find((e) => e.id === eventoId)
    const ins = inscricoes.filter((i) => i.evento_id === eventoId && (contaNoEvento(i) || i.conferido))
    const { pacote, falhas } = await baixarPacote({
      evento: { id: evento.id, nome: evento.nome, data: evento.data, ativo: evento.ativo },
      inscricoes: ins,
      pessoaPorId,
      baixarFoto: async (path) => {
        const { data, error } = await supabase.storage.from('fotos').download(path)
        if (error) throw error
        return data
      },
      aoProgredir,
    })
    setPacotes((ps) => [...ps.filter((p) => p.evento_id !== eventoId), pacote])
    return { pacote, falhas }
  }

  async function sair() {
    const n = await contarFila().catch(() => 0)
    if (n) return avisar(`Há ${n} conferência(s) offline ainda não enviada(s). Conecte à internet antes de sair.`, 'erro')
    await apagarTudo().catch(() => {})
    try { localStorage.removeItem(PERFIL) } catch { /* sem storage */ }
    setPacotes([])
    await supabase.auth.signOut({ scope: navigator.onLine ? 'global' : 'local' })
    setSession(null)
  }

  // ---------- Índices ----------
  const eventoPorId = useMemo(() => Object.fromEntries(evEf.map((e) => [e.id, e])), [evEf])
  const pessoaPorId = useMemo(() => Object.fromEntries(peEf.map((p) => [p.id, p])), [peEf])
  const inscPorPessoa = useMemo(() => {
    const m = {}
    for (const i of inEf) (m[i.pessoa_id] ||= []).push(i)
    return m
  }, [inEf])
  const inscPorEvento = useMemo(() => {
    const m = {}
    for (const i of inEf) (m[i.evento_id] ||= []).push(i)
    return m
  }, [inEf])

  // eventos em que a pessoa está inscrita (ativos)
  const eventosAtivosDaPessoa = useCallback(
    (pid) => (inscPorPessoa[pid] || []).filter((i) => i.status === 'ativa').map((i) => i.evento_id),
    [inscPorPessoa]
  )

  const eventosDisponiveis = useMemo(() => {
    const hoje = hojeSP()
    return eventos.filter((e) => e.ativo && (!e.data || e.data >= hoje))
  }, [eventos])

  // ---------- Ações ----------
  async function salvarPessoa(dados, eventosSelecionados, existente) {
    // caminho novo (SQL 006): cadastro + inscrições numa transação só no banco
    const { data: r, error: erroRpc } = await supabase.rpc('salvar_pessoa', {
      p_pessoa: dados, p_eventos: eventosSelecionados, p_novo: !existente,
    })
    if (!erroRpc) {
      r.inscricoes.forEach(aplicarInscricao)
      setPessoas((ps) => {
        const outros = ps.filter((p) => p.id !== r.pessoa.id)
        return [...outros, r.pessoa].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
      })
      return r.pessoa
    }
    // banco ainda sem o SQL 006: segue o caminho antigo, passo a passo
    if (!(erroRpc.code === 'PGRST202' || /could not find the function/i.test(erroRpc.message))) throw erroRpc
    const { id, ...campos } = dados
    let pessoa
    if (existente) {
      const { data, error } = await supabase.from('pessoas').update(campos).eq('id', id).select().single()
      if (error) throw error
      pessoa = data
    } else {
      const { data, error } = await supabase.from('pessoas').insert({ id, ...campos }).select().single()
      if (error) throw error
      pessoa = data
    }

    const atuais = inscPorPessoa[pessoa.id] || []
    const novos = []
    // inscrever / reativar
    for (const evId of eventosSelecionados) {
      const ex = atuais.find((i) => i.evento_id === evId)
      if (!ex) novos.push({ pessoa_id: pessoa.id, evento_id: evId, status: 'ativa' })
      else if (ex.status !== 'ativa') {
        const { data, error } = await supabase.from('inscricoes')
          .update({ status: 'ativa', motivo_cancelamento: null, cancelado_em: null }).eq('id', ex.id).select().single()
        if (error) throw error
        aplicarInscricao(data)
      }
    }
    if (novos.length) {
      const { data, error } = await supabase.from('inscricoes').insert(novos).select()
      if (error) throw error
      data.forEach(aplicarInscricao)
    }
    // desmarcar
    for (const ex of atuais.filter((i) => i.status === 'ativa' && !eventosSelecionados.includes(i.evento_id))) {
      const { data, error } = await supabase.from('inscricoes')
        .update({ status: 'cancelada', motivo_cancelamento: 'manual', cancelado_em: new Date().toISOString() })
        .eq('id', ex.id).select().single()
      if (error) throw error
      aplicarInscricao(data)
      await supabase.from('historico_cancelamento').insert({
        evento_id: ex.evento_id, evento_nome: eventoPorId[ex.evento_id]?.nome, pessoa_id: pessoa.id,
        pessoa_nome: pessoa.nome, status_anterior: 'inscrito', novo_status: 'desmarcado', origem: 'manual', motivo: 'manual',
      })
    }

    setPessoas((ps) => {
      const outros = ps.filter((p) => p.id !== pessoa.id)
      return [...outros, pessoa].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    })
    return pessoa
  }

  async function excluirPessoa(p) {
    const { error } = await supabase.from('pessoas').delete().eq('id', p.id)
    if (error) throw error
    if (p.foto_path) await supabase.storage.from('fotos').remove([p.foto_path])
    const docs = (p.documentos || []).map((d) => d.path).filter(Boolean)
    if (docs.length) await supabase.storage.from('documentos').remove(docs)
    setPessoas((ps) => ps.filter((x) => x.id !== p.id))
    setInscricoes((is) => is.filter((i) => i.pessoa_id !== p.id))
  }

  async function marcar(tipo, pessoaId, eventoId, valor) {
    const pacote = pacotes.find((p) => p.evento_id === eventoId)
    const offline = async () => {
      if (!pacote) throw new Error('Sem internet e este evento não foi baixado para offline')
      const r = await marcarOffline(pacote, { tipo, pessoa_id: pessoaId, evento_id: eventoId, valor, por: profile?.nome || '' })
      setPacotes((ps) => ps.map((p) => (p.evento_id === eventoId ? r.pacote : p)))
      aplicarInscricao(r.inscricao)
      await atualizarPendentes()
      return r.inscricao
    }
    if (!navigator.onLine) return offline()
    const fn = tipo === 'abada' ? 'marcar_abada' : 'marcar_conferido'
    const { data, error } = await supabase.rpc(fn, { p_pessoa: pessoaId, p_evento: eventoId, p_valor: valor })
    // internet "ligada" mas sem resposta (rede do evento instável): guarda na fila
    if (error && pacote && /fetch|network|Failed/i.test(error.message)) return offline()
    if (error) throw error
    aplicarInscricao(data)
    if (pacote) { // mantém a cópia offline em dia
      const novo = aplicarNoPacote(pacote, data)
      salvarPacote(novo).catch(() => {})
      setPacotes((ps) => ps.map((p) => (p.evento_id === eventoId ? novo : p)))
    }
    return data
  }

  async function salvarEvento(dados) {
    const { id, ...campos } = dados
    const q = id
      ? supabase.from('eventos').update(campos).eq('id', id).select().single()
      : supabase.from('eventos').insert(campos).select().single()
    const { data, error } = await q
    if (error) throw error
    setEventos((es) => (id ? es.map((e) => (e.id === id ? data : e)) : [data, ...es]))
    if (id && campos.ativo === false) await recarregar() // trigger cancela as inscrições
    return data
  }

  async function excluirEvento(id) {
    const { error } = await supabase.from('eventos').delete().eq('id', id)
    if (error) throw error
    setEventos((es) => es.filter((e) => e.id !== id))
    setInscricoes((is) => is.filter((i) => i.evento_id !== id))
  }

  const role = profile?.role
  const valor = {
    session, profile, role, carregarPerfil,
    isAdmin: role === 'admin', isStaff: role === 'admin' || role === 'user', isLeitor: role === 'leitor',
    eventos: evEf, pessoas: peEf, inscricoes: inEf, carregando, recarregar,
    online, pacotes, pendentes, baixarOffline, sincronizarAgora, sair, virar, setVirar, dadosProntos,
    eventoPorId, pessoaPorId, inscPorPessoa, inscPorEvento, eventosAtivosDaPessoa, eventosDisponiveis,
    salvarPessoa, excluirPessoa, marcar, salvarEvento, excluirEvento,
    toast, avisar, recuperacao, setRecuperacao, drive, carregarDrive,
  }
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}
