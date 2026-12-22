import 'fake-indexeddb/auto'
import assert from 'node:assert/strict'
Object.defineProperty(globalThis, 'navigator', { value: { onLine: false }, writable: true, configurable: true })
globalThis.URL.createObjectURL = () => 'blob:x'
const off = await import('../src/lib/offline.js')

const evento = { id: 'E1', nome: 'Nona', data: '2026-12-20', ativo: true }
const pessoaPorId = { P1: { id: 'P1', nome: 'Ana', foto_path: 'P1/a.jpg' }, P2: { id: 'P2', nome: 'Bia', foto_path: null } }
const inscricoes = [
  { id: 1, pessoa_id: 'P1', evento_id: 'E1', conferido: false, conferido_em: null },
  { id: 2, pessoa_id: 'P2', evento_id: 'E1', conferido: false, conferido_em: null },
]
let progresso = []
const { pacote, falhas } = await off.baixarPacote({ evento, inscricoes, pessoaPorId,
  baixarFoto: async () => new Blob(['img']), aoProgredir: (a, b) => progresso.push(`${a}/${b}`) })
assert.equal(falhas, 0); assert.equal(pacote.pessoas.length, 2); assert.deepEqual(progresso.at(-1), '1/1')
assert.equal(await off.fotoOffline('P1/a.jpg'), 'blob:x')

// marca offline: pacote atualizado + fila
let r = await off.marcarOffline(pacote, { tipo: 'conferido', pessoa_id: 'P1', evento_id: 'E1', valor: true, por: 'Porta' })
assert.equal(r.inscricao.conferido, true); assert.ok(r.inscricao.conferido_em); assert.equal(r.inscricao.pendente, true)
r = await off.marcarOffline(r.pacote, { tipo: 'abada', pessoa_id: 'P2', evento_id: 'E1', valor: true, por: 'Porta' })
assert.equal(await off.contarFila(), 2)
const salvo = (await off.listarPacotes())[0]
assert.equal(salvo.inscricoes.find((i) => i.pessoa_id === 'P1').conferido, true)

// rede cai no meio: para e mantém o resto na fila
let chamadas = 0
let res = await off.sincronizar(async () => { chamadas++; throw new Error('TypeError: Failed to fetch') })
assert.equal(res.enviados, 0); assert.equal(await off.contarFila(), 2)

// erro desconhecido (ex.: banco sem a migration 004): não perde nada
res = await off.sincronizar(async () => { throw new Error('Could not find the function public.marcar_conferido') })
assert.equal(await off.contarFila(), 2)

// servidor recusa o 1º (regra), aceita o 2º
navigator.onLine = true
const enviados = []
res = await off.sincronizar(async (it) => { if (it.tipo === 'conferido') throw new Error('leitor não pode'); enviados.push(it) })
assert.equal(res.enviados, 1); assert.equal(res.recusados.length, 1); assert.equal(await off.contarFila(), 0)
assert.ok(enviados[0].em, 'manda o horário real da marcação')

// LGPD: pacote de evento passado sai do aparelho um dia depois (fila vazia aqui)
assert.equal((await off.limparPacotesVencidos('2026-12-21')).length, 1, 'no dia seguinte ainda fica')
assert.equal((await off.limparPacotesVencidos('2026-12-22')).length, 0, 'dois dias depois sai')
assert.equal(await off.fotoOffline('P1/a.jpg'), null, 'a foto sai junto')

await off.apagarTudo()
assert.equal((await off.listarPacotes()).length, 0)
console.log('offline: todos os testes passaram')
