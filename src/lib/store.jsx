import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { api, ErroApi } from './api'
import { hojeSP } from './utils'
import { driveStatus } from './drive'
import { listarPacotes, baixarPacote, marcarOffline, aplicarNoPacote, salvarPacote, sincronizar, contarFila, apagarTudo, limparPacotesVencidos, enxugarPacotes } from './offline'

const PERFIL = 'pcd_perfil'
const lerPerfilSalvo = () => { try { return JSON.parse(localStorage.getItem(PERFIL)) } catch { return null } }
const guardarPerfil = (p) => { try { p ? localStorage.setItem(PERFIL, JSON.stringify(p)) : localStorage.removeItem(PERFIL) } catch { /* sem storage */ } }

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
  const [dadosProntos, setDadosProntos] = useState(false) // 1ª carga terminou: libera a rampa do login
  const [toast, setToast] = useState(null)
  const [recuperacao, setRecuperacao] = useState(false)
  const [drive, setDrive] = useState({ conectado: false })
  const carregarDrive = useCallback(async () => setDrive(await driveStatus()), [])
  const [online, setOnline] = useState(() => navigator.onLine)
  const [pacotes, setPacotes] = useState([])
  const [pendentes, setPendentes] = useState(0)
  const [virar, setVirar] = useState(null) // transição do login: null | 'saindo' (login na tela esperando a rampa)
  const toastTimer = useRef(null)

  const avisar = useCallback((msg, tipo = 'ok') => {
    setToast({ msg, tipo })
    clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setToast(null), 3500)
  }, [])

  // ---------- Sessão ----------
  // session: undefined = verificando | null = sem login | { user: { id } }
  const aplicarPerfil = useCallback((p) => {
    guardarPerfil(p)
    setProfile(p)
    setSession(p ? { user: { id: p.id } } : null)
  }, [])

  const carregarPerfil = useCallback(async () => {
    try {
      aplicarPerfil(await api.eu())
    } catch (e) {
      const salvo = lerPerfilSalvo()
      // sem internet: entra com o perfil guardado no aparelho (a conferência usa a lista baixada)
      if (!(e instanceof ErroApi) && salvo) { setProfile(salvo); setSession({ user: { id: salvo.id }, offline: true }); return }
      aplicarPerfil(null)
    }
  }, [aplicarPerfil])
  useEffect(() => { carregarPerfil() }, [carregarPerfil])

  // devolve o perfil, ou { etapa } quando o administrador ainda precisa do código do autenticador
  const entrar = useCallback(async (login, senha) => {
    const p = await api.login(login, senha)
    if (!p.etapa) aplicarPerfil(p)
    return p
  }, [aplicarPerfil])

  const trocarSenha = useCallback(async (senha) => aplicarPerfil(await api.trocarSenha(senha)), [aplicarPerfil])
  // código pelo WhatsApp: confere, grava a senha nova e já entra
  const entrarComCodigo = useCallback(async (login, codigo, senha) => {
    const p = await api.confirmarCodigo(login, codigo, senha)
    if (!p.etapa) aplicarPerfil(p)
    return p
  }, [aplicarPerfil])

  // ---------- Dados ----------
  // leitor (portaria) recebe só os dados da conferência (nome, CPF, foto, acompanhante)
  const papelRef = useRef(null)
  papelRef.current = profile?.role
  const ultimaBusca = useRef(null) // horário do servidor na última busca (para pegar só o que mudou)
  const recarregar = useCallback(async () => {
    setCarregando(true)
    try {
      const d = await api.dados()
      ultimaBusca.current = d.agora
      setEventos(d.eventos)
      setPessoas(d.pessoas)
      setInscricoes(d.inscricoes)
    } catch (e) {
      if (navigator.onLine) avisar('Erro ao carregar dados: ' + e.message, 'erro')
    } finally {
      setCarregando(false)
      setDadosProntos(true)
    }
  }, [avisar])

  useEffect(() => {
    if (!profile || profile.semPerfil || !profile.ativo || profile.trocar_senha || session?.offline) return
    // limpeza de inscrições de eventos que já passaram (o servidor também faz isso sozinho)
    api.expiradas().catch(() => {}).then(() => recarregar())
    carregarDrive()

    // conferências e retiradas feitas em outros aparelhos: busca o que mudou a cada 8 segundos
    const t = setInterval(async () => {
      if (!navigator.onLine || !ultimaBusca.current || document.hidden) return
      try {
        const d = await api.mudancas(ultimaBusca.current)
        ultimaBusca.current = d.agora
        if (d.inscricoes.length) setInscricoes((atual) => {
          const m = new Map(atual.map((i) => [i.id, i]))
          for (const i of d.inscricoes) m.set(i.id, i)
          return [...m.values()]
        })
      } catch (e) {
        if (e.status === 401) carregarPerfil()
      }
    }, 8000)
    return () => clearInterval(t)
  }, [profile, session, recarregar, carregarDrive, carregarPerfil])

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
    limparPacotesVencidos(hojeSP()).catch(() => listarPacotes())
      .then(() => enxugarPacotes(lerPerfilSalvo()?.role === 'leitor')) // pacotes antigos guardavam a pessoa inteira
      .catch(() => listarPacotes()).then(setPacotes).catch(() => {})
    atualizarPendentes()
  }, [atualizarPendentes])

  const sincronizarFila = useCallback(async () => {
    const { enviados, recusados } = await sincronizar(async (it) => {
      await api.marcar(it.tipo === 'abada' ? 'abada' : 'conferido', it.pessoa_id, it.evento_id, it.valor, it.em)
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
      portaria: profile?.role === 'leitor',
      baixarFoto: (path) => api.baixarArquivo('fotos', path),
      aoProgredir,
    })
    setPacotes((ps) => [...ps.filter((p) => p.evento_id !== eventoId), pacote])
    return { pacote, falhas }
  }

  async function sair() {
    const n = await contarFila().catch(() => 0)
    if (n) return avisar(`Há ${n} conferência(s) offline ainda não enviada(s). Conecte à internet antes de sair.`, 'erro')
    await apagarTudo().catch(() => {})
    setPacotes([])
    await api.sair().catch(() => {})
    aplicarPerfil(null)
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
    // cadastro + inscrições numa transação só no banco
    const r = await api.salvarPessoa(dados, eventosSelecionados, !existente)
    r.inscricoes.forEach(aplicarInscricao)
    setPessoas((ps) => {
      const outros = ps.filter((p) => p.id !== r.pessoa.id)
      return [...outros, r.pessoa].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    })
    return r.pessoa
  }

  async function excluirPessoa(p) {
    const r = await api.excluirPessoa(p.id) // o servidor apaga a foto, os documentos e manda a pasta do Drive para a lixeira
    setPessoas((ps) => ps.filter((x) => x.id !== p.id))
    setInscricoes((is) => is.filter((i) => i.pessoa_id !== p.id))
    return r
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
    let data
    try {
      data = await api.marcar(tipo === 'abada' ? 'abada' : 'conferido', pessoaId, eventoId, valor)
    } catch (e) {
      // internet "ligada" mas sem resposta (rede do evento instável): guarda na fila
      if (pacote && !(e instanceof ErroApi)) return offline()
      throw e
    }
    aplicarInscricao(data)
    if (pacote) { // mantém a cópia offline em dia
      const novo = aplicarNoPacote(pacote, data)
      salvarPacote(novo).catch(() => {})
      setPacotes((ps) => ps.map((p) => (p.evento_id === eventoId ? novo : p)))
    }
    return data
  }

  async function salvarEvento(dados) {
    const data = await api.salvarEvento(dados)
    setEventos((es) => (dados.id ? es.map((e) => (e.id === dados.id ? data : e)) : [data, ...es]))
    if (dados.id && dados.ativo === false) await recarregar() // o banco cancela as inscrições
    return data
  }

  async function excluirEvento(id) {
    await api.excluirEvento(id)
    setEventos((es) => es.filter((e) => e.id !== id))
    setInscricoes((is) => is.filter((i) => i.evento_id !== id))
  }

  const role = profile?.role
  // primeira carga ainda a caminho (com internet): as listas mostram esqueleto; a portaria offline usa os pacotes na hora
  const esperandoDados = !dadosProntos && online && !session?.offline
  const valor = {
    session, profile, role, carregarPerfil, entrar, entrarComCodigo, trocarSenha, aplicarPerfil,
    isAdmin: role === 'admin', isStaff: role === 'admin' || role === 'user', isLeitor: role === 'leitor',
    eventos: evEf, pessoas: peEf, inscricoes: inEf, carregando, recarregar,
    online, pacotes, pendentes, baixarOffline, sincronizarAgora, sair, virar, setVirar, dadosProntos, esperandoDados,
    eventoPorId, pessoaPorId, inscPorPessoa, inscPorEvento, eventosAtivosDaPessoa, eventosDisponiveis,
    salvarPessoa, excluirPessoa, marcar, salvarEvento, excluirEvento,
    toast, avisar, recuperacao, setRecuperacao, drive, carregarDrive,
  }
  return <Ctx.Provider value={valor}>{children}</Ctx.Provider>
}
