/**
 * WB20 — PÁGINA DE TESTES (Round 4.7 · pedido do proprietário).
 *
 * Primeira página do preview: mostra o que ESTÁ FEITO, o que ESTÁ A SER
 * FEITO e o que FALTA — com entrada DIRETA no Editor & Tester (o
 * ambiente3D de colocação/edição/remoção/bloqueios/consequências) e
 * acessos ao jogo e aos instrumentos existentes.
 *
 * Acesso: `/` (raiz sem parâmetros) ou `/?wb20=test`
 */
import React from 'react';

interface RoundRow {
  id: string;
  name: string;
  status: 'done' | 'current' | 'todo';
  note: string;
}

const ROUNDS: RoundRow[] = [
  { id: '4.1–4.2', name: 'Paredes laterais + robustez', status: 'done', note: 'geometria real, validações, erros compreensíveis' },
  { id: '4.3 · 4.3.1', name: 'Conexões geométricas + integridade entre camadas', status: 'done', note: 'aresta partilhada sem paredes duplicadas; identidade lógica' },
  { id: '4.4', name: 'Geração de novas formas', status: 'done', note: 'contornos novos a partir de parâmetros (mulberry32 + rejeição)' },
  { id: '4.5', name: 'Adaptação inteligente', status: 'done', note: 'peças próximas → auto/ponte/proposta; bloqueios preservados' },
  { id: '4.6', name: 'Construção de estruturas maiores', status: 'done', note: 'contorno reconstruído, transições Δh, superfícies coerentes' },
  { id: '4.7', name: 'Validação visual e interação', status: 'done', note: 'Página + Editor & Tester3D:12 verificações vivas,4 abas, propostas' },
  { id: 'slice', name: 'Vertical Slice (parte jogável)', status: 'current', note: 'JOGÁVEL: física+colisões testadas (23 testes),9 critérios ao vivo, edição+reteste' },
];

const LINKS: Array<{ href: string; label: string; desc: string }> = [
  { href: '?wb20=slice', label: '▶ JOGAR O SLICE (novo)', desc: 'vertical slice jogável · WASD+espaço · física real ·9 critérios ao vivo' },
  { href: '?wb20=editor',  label: 'ABRIR EDITOR & TESTER', desc: '3D interativo · colocar, editar, remover, bloquear · propostas · verificações ao vivo' },
  { href: '?wb20=game', label: 'JOGO (Moldes)', desc: 'o jogo completo — testar por lá também' },
  { href: '?wb20=1&mesh=gen-connect-chain', label: 'Preview de malha · estrutura', desc: 'cadeia de3 formas + contorno reconstruído (captura wb20-22)' },
  { href: '?wb20=1', label: 'Visualizador de topologia', desc: 'cenários DCEL, relações, sensores (WB20-02)' },
];

export function Wb20TestPortal() {
  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        overflow: 'auto',
        background: '#14100d',
        color: '#e8dcc8',
        fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
      }}
    >
      <div style={{ maxWidth: 980, margin: '0 auto', padding: '40px 24px 64px' }}>
        {/* Cabeçalho */}
        <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13, color: '#c84b31', letterSpacing: 2 }}>
          WB20 · WORLD BUILDER
        </div>
        <h1 style={{ fontSize: 34, fontWeight: 800, margin: '6px 0 4px', color: '#f3e9d8' }}>
          Ambiente de Testes
        </h1>
        <p style={{ color: '#a89880', fontSize: 15, maxWidth: 720, lineHeight: 1.6, margin: 0 }}>
          Acompanha o que já está feito, o que está a ser feito agora e o que ainda falta.
          Tudo aqui corre sobre a implementação real (kernel DCEL + construtores de malha) —
          sem geometria ilustrativa à parte.
        </p>

        {/* Estado das rondas */}
        <h2 style={{ fontSize: 15, fontWeight: 700, color: '#e0a458', margin: '34px 0 12px', textTransform: 'uppercase', letterSpacing: 1 }}>
          Estado da sequência
        </h2>
        <div style={{ display: 'grid', gap: 8 }}>
          {ROUNDS.map((r) => (
            <div
              key={r.id}
              style={{
                display: 'grid',
                gridTemplateColumns: '110px 1fr auto',
                gap: 14,
                alignItems: 'center',
                background: r.status === 'current' ? '#2a2015' : '#1d1813',
                border: `1px solid ${r.status === 'current' ? '#c84b31' : '#3a2f24'}`,
                borderRadius: 8,
                padding: '10px 14px',
              }}
            >
              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: '#e0a458' }}>{r.id}</div>
              <div>
                <div style={{ fontWeight: 700, fontSize: 14, color: r.status === 'todo' ? '#7a6a58' : '#f3e9d8' }}>
                  {r.name}
                </div>
                <div style={{ fontSize: 12, color: '#a89880', marginTop: 2 }}>{r.note}</div>
              </div>
              <div
                style={{
                  fontFamily: "'JetBrains Mono', monospace",
                  fontSize: 11,
                  fontWeight: 700,
                  padding: '4px 10px',
                  borderRadius: 999,
                  color: r.status === 'done' ? '#7fc96b' : r.status === 'current' ? '#14100d' : '#7a6a58',
                  background: r.status === 'current' ? '#e0a458' : 'transparent',
                  border: r.status === 'todo' ? '1px solid #3a2f24' : 'none',
                  whiteSpace: 'nowrap',
                }}
              >
                {r.status === 'done' ? 'CONCLUÍDO' : r.status === 'current' ? 'EM CURSO' : 'PENDENTE'}
              </div>
            </div>
          ))}
        </div>

        {/* Entradas */}
        <h2 style={{ fontSize: 15, fontWeight: 700, color: '#e0a458', margin: '34px 0 12px', textTransform: 'uppercase', letterSpacing: 1 }}>
          Entradas
        </h2>
        <div style={{ display: 'grid', gap: 10 }}>
          {LINKS.map((l, i) => (
            <a
              key={l.href}
              href={l.href}
              style={{
                display: 'block',
                textDecoration: 'none',
                background: i === 0 ? '#c84b31' : '#1d1813',
                color: i === 0 ? '#14100d' : '#e8dcc8',
                border: `1px solid ${i === 0 ? '#c84b31' : '#3a2f24'}`,
                borderRadius: 10,
                padding: '16px 20px',
              }}
            >
              <div style={{ fontWeight: 800, fontSize: i === 0 ? 18 : 14, letterSpacing: i === 0 ? 1 : 0 }}>
                {l.label} {i === 0 ? '→' : ''}
              </div>
              <div style={{ fontSize: 13, opacity: 0.85, marginTop: 4, color: i === 0 ? '#2a140c' : '#a89880' }}>
                {l.desc}
              </div>
            </a>
          ))}
        </div>

        {/* O que podes fazer no editor */}
        <h2 style={{ fontSize: 15, fontWeight: 700, color: '#e0a458', margin: '34px 0 12px', textTransform: 'uppercase', letterSpacing: 1 }}>
          No Editor & Tester
        </h2>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 8 }}>
          {[
            ['Colocar', 'forma gerada nova ao clicar no chão'],
            ['Editar', 'material, intenção de ligação, bloqueio'],
            ['Remover', 'peça sai e as propostas são limpas'],
            ['Bloquear', 'locked intocável pela automação'],
            ['Propostas', 'confirmar ou recusar (você decide)'],
            ['Consequências', 'log de cada operação + relatórios'],
            ['Verificações', '12 fluxos ao vivo, verde = verdade'],
            ['Estado', 'topologia, regiões, estruturas'],
          ].map(([t, d]) => (
            <div key={t} style={{ background: '#1d1813', border: '1px solid #3a2f24', borderRadius: 8, padding: '10px 12px' }}>
              <div style={{ fontWeight: 700, fontSize: 13, color: '#7fc96b' }}>{t}</div>
              <div style={{ fontSize: 12, color: '#a89880', marginTop: 2 }}>{d}</div>
            </div>
          ))}
        </div>

        <p style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: '#6a5a48', marginTop: 36, lineHeight: 1.7 }}>
          docs/world-builder/wb20/05-ROTEIRO-VERTICAL-SLICE.md · evidências em docs/world-builder/wb20/evidence/ ·
          testes: npx vitest run src/wb20/
        </p>
      </div>
    </div>
  );
}
