import type { RoomDefinition, RoomId } from './types';

export const ROOMS: Record<RoomId, RoomDefinition> = {
  // ── Mapa vazio para testes: apenas o boneco e o chão (sem nada mais)
  room0_vazio: {
    id: 'room0_vazio',
    title: 'Sala Vazia · Testes',
    subtitle: 'Boneco, chão e gama de espinhos',
    worldHalfExtent: 60, // 120m x 120m sandbox
    spawn: { x: 0, y: 0.6, z: 0 },
    blocks: [],
    // Gama de teste de espinhos: 3 colunas em alturas diferentes + 1 no chão
    spikes: [
      { id: 'spk_chao', x: 3.4, y: 0, z: -6, w: 4.2, d: 2.8, countX: 5, countZ: 3 },
      { id: 'spk_col_baixa', x: -6.5, y: 1.0, z: -9, w: 3.2, d: 3.2, countX: 4, countZ: 4, platH: 1.0 },
      { id: 'spk_col_media', x: 0, y: 1.8, z: -13, w: 3.2, d: 3.2, countX: 4, countZ: 4, platH: 1.8 },
      { id: 'spk_col_alta', x: 6.5, y: 2.6, z: -17, w: 3.2, d: 3.2, countX: 4, countZ: 4, platH: 2.6 },
    ],
    enemies: [],
    totems: [],
    puzzles: [],
    sparks: [],
  },

  room1_1km2: {
    id: 'room1_1km2',
    title: 'Sala 01 · Câmara de 1 km²',
    subtitle: 'Ponto A → Enigmas → Ponto B',
    worldHalfExtent: 500, // 1000m x 1000m = 1 km²
    spawn: { x: 0, y: 0.6, z: 22 },
    portal: { x: 0, y: 0, z: -42, nextRoom: 'room2_ascent' },
    blocks: [
      // Ponto A spawn pedestal
      { id: 'spawn_pad', x: 0, y: 0.25, z: 22, w: 8, h: 0.5, d: 8, kind: 'block', color: 0xe6d3b3 },

      // Blocos pesados empurráveis para testar esforço e física
      { id: 'push_crate_1', x: 3.5, y: 1.0, z: 14.5, w: 2.0, h: 2.0, d: 2.0, kind: 'pushable', color: 0xb87644 },
      { id: 'push_crate_2', x: -4.2, y: 1.0, z: 14.5, w: 2.0, h: 2.0, d: 2.0, kind: 'pushable', color: 0xa66538 },

      // Zona 1: Pista de saltos e túnel (lado esquerdo, x < 0)
      { id: 'step_1', x: -10, y: 0.75, z: 14, w: 5, h: 1.5, d: 5, kind: 'block', color: 0xdca977 },
      { id: 'step_2', x: -16, y: 1.5, z: 8, w: 5, h: 3.0, d: 5, kind: 'block', color: 0xd18a56 },
      { id: 'step_3', x: -16, y: 2.25, z: -2, w: 6, h: 4.5, d: 8, kind: 'block', color: 0xc26c42 },
      // Archway tunnel for Sphere rolling test
      { id: 'arch_pillar_l', x: -21, y: 1.6, z: 16, w: 1.2, h: 3.2, d: 3.0, kind: 'block', color: 0xd7bfa0 },
      { id: 'arch_pillar_r', x: -17, y: 1.6, z: 16, w: 1.2, h: 3.2, d: 3.0, kind: 'block', color: 0xd7bfa0 },
      { id: 'arch_top', x: -19, y: 3.5, z: 16, w: 5.4, h: 1.0, d: 3.0, kind: 'arch_top', color: 0xb85232 },

      // Zona 2: Placa de Peso & Ponte Elevadiça (Puzzle 1)
      { id: 'weight_plaza', x: -8, y: 0.25, z: -12, w: 10, h: 0.5, d: 8, kind: 'block', color: 0xe2cfb2 },
      {
        id: 'bridge_weight',
        x: -2,
        y: 1.0,
        z: -24,
        w: 5.5,
        h: 0.6,
        d: 9,
        kind: 'bridge_lift',
        color: 0xe5a93c,
        puzzleId: 'puz_weight',
        active: false,
      },

      // Zona 3: Torre de Escalada na Parede (Triângulo Wall-Walk)
      { id: 'climb_base', x: 14, y: 0.4, z: 10, w: 7, h: 0.8, d: 7, kind: 'block', color: 0xe2cfb2 },
      { id: 'climb_wall_main', x: 18, y: 5.0, z: 0, w: 2.4, h: 10.0, d: 7.5, kind: 'wall_climb', color: 0x3b8677 },
      { id: 'climb_wall_opp', x: 11.5, y: 4.5, z: 0, w: 2.0, h: 9.0, d: 6.0, kind: 'wall_climb', color: 0x3b8677 },
      { id: 'climb_top_deck', x: 18, y: 9.6, z: -7.5, w: 7.5, h: 0.8, d: 7.5, kind: 'block', color: 0xdca977 },

      // Zona 4: Plataforma Central & Ponte Etérea (Estrela Ressonância Puzzle 2)
      { id: 'mid_plaza', x: 0, y: 0.5, z: -12, w: 9, h: 1.0, d: 9, kind: 'block', color: 0xe6d3b3 },
      {
        id: 'bridge_star',
        x: 0,
        y: 1.0,
        z: -29,
        w: 5.5,
        h: 0.5,
        d: 12,
        kind: 'bridge_hidden',
        color: 0x4e6bbf,
        puzzleId: 'puz_star',
        active: false,
      },
      { id: 'portal_plaza', x: 0, y: 0.25, z: -41, w: 12, h: 0.5, d: 10, kind: 'block', color: 0xe2cfb2 },

      // Marcos arquitetônicos na escala 1 km² (1000m x 1000m) - estilo Pedras Negras / Terracota
      { id: 'obelisk_n', x: 0, y: 14, z: -140, w: 6, h: 28, d: 6, kind: 'monolith', color: 0xc26c42 },
      { id: 'obelisk_s', x: 0, y: 14, z: 140, w: 6, h: 28, d: 6, kind: 'monolith', color: 0xc26c42 },
      { id: 'obelisk_e', x: 140, y: 14, z: 0, w: 6, h: 28, d: 6, kind: 'monolith', color: 0xd99b26 },
      { id: 'obelisk_w', x: -140, y: 14, z: 0, w: 6, h: 28, d: 6, kind: 'monolith', color: 0xd99b26 },

      { id: 'far_nw', x: -320, y: 22, z: -320, w: 12, h: 44, d: 12, kind: 'monolith', color: 0x9e4b30 },
      { id: 'far_ne', x: 320, y: 22, z: -320, w: 12, h: 44, d: 12, kind: 'monolith', color: 0x9e4b30 },
      { id: 'far_sw', x: -320, y: 22, z: 320, w: 12, h: 44, d: 12, kind: 'monolith', color: 0x9e4b30 },
      { id: 'far_se', x: 320, y: 22, z: 320, w: 12, h: 44, d: 12, kind: 'monolith', color: 0x9e4b30 },
    ],
    spikes: [
      { id: 'spk_1', x: -6, y: 0, z: 10, w: 3.6, d: 2.2, countX: 3, countZ: 2 },
      { id: 'spk_2', x: 9, y: 0, z: 2, w: 3.4, d: 2.4, countX: 3, countZ: 2 },
      { id: 'spk_3', x: -16, y: 4.5, z: -2, w: 2.8, d: 2.0, countX: 2, countZ: 2 },
    ],
    enemies: [
      {
        id: 'en_cube_1',
        kind: 'cube_sentinel',
        copyShape: 'cube',
        startX: -10,
        startY: 0,
        startZ: 2,
        patrolAxis: 'x',
        patrolRange: 5.5,
        speed: 3.2,
      },
      {
        id: 'en_pyr_1',
        kind: 'pyramid_hopper',
        copyShape: 'triangle',
        startX: 11,
        startY: 0,
        startZ: -10,
        patrolAxis: 'z',
        patrolRange: 5.0,
        speed: 3.8,
      },
      {
        id: 'en_spiky_1',
        kind: 'spiky_crawler',
        copyShape: 'triangle',
        startX: 1,
        startY: 0,
        startZ: 6,
        patrolAxis: 'x',
        patrolRange: 5.5,
        speed: 2.6,
      },
      {
        id: 'en_spiky_2',
        kind: 'spiky_crawler',
        copyShape: 'triangle',
        startX: 20,
        startY: 0,
        startZ: -12,
        patrolAxis: 'z',
        patrolRange: 5.0,
        speed: 2.8,
      },
      {
        id: 'en_orb_1',
        kind: 'rolling_orb',
        copyShape: 'sphere',
        startX: 28,
        startY: 0,
        startZ: 14,
        patrolAxis: 'x',
        patrolRange: 9.0,
        speed: 5.6,
      },
    ],
    totems: [
      { id: 'tot_sphere', shape: 'sphere', x: -5.5, y: 0, z: 22, label: 'Molde Esfera' },
      { id: 'tot_cube', shape: 'cube', x: 5.5, y: 0, z: 22, label: 'Molde Cubo' },
      { id: 'tot_tri', shape: 'triangle', x: 8.5, y: 0, z: 14, label: 'Molde Triângulo' },
      { id: 'tot_star', shape: 'star', x: -4.5, y: 1.0, z: -12, label: 'Molde Estrela' },
    ],
    // ── Quebra-cabeças de encaixe: cada buraco só aceita a sua forma exata
    puzzles: [
      {
        id: 'puz_socket_sphere',
        kind: 'shape_socket',
        x: 0,
        y: 1.6,
        z: 16,
        ry: Math.PI,
        requiredShape: 'sphere',
        targetBridgeId: 'bridge_weight',
        label: 'Buraco Redondo (Esfera)',
      },
      {
        id: 'puz_socket_cube',
        kind: 'shape_socket',
        x: -8,
        y: 1.6,
        z: -12,
        requiredShape: 'cube',
        targetBridgeId: 'bridge_weight',
        label: 'Buraco Quadrado (Cubo)',
      },
      {
        id: 'puz_socket_triangle',
        kind: 'shape_socket',
        x: 14,
        y: 1.9,
        z: 7.5,
        ry: -Math.PI / 2,
        requiredShape: 'triangle',
        targetBridgeId: 'bridge_star',
        label: 'Buraco Triangular (Triângulo)',
      },
      {
        id: 'puz_socket_star',
        kind: 'shape_socket',
        x: 3.2,
        y: 2.1,
        z: -12,
        requiredShape: 'star',
        targetBridgeId: 'bridge_star',
        label: 'Buraco Estrela (Estrela)',
      },
    ],
    sparks: [
      { id: 'sp_1', x: -19, y: 1.3, z: 16 }, // Inside arch tunnel
      { id: 'sp_2', x: -16, y: 6.2, z: -4.5 }, // Top of step 3
      { id: 'sp_3', x: 18, y: 11.2, z: -7.5 }, // Top of wall-climb tower
      { id: 'sp_4', x: 0, y: 2.3, z: -29 }, // On star bridge
      { id: 'sp_5', x: 0, y: 1.5, z: -70 }, // Open 1 km² exploration north
      { id: 'sp_6', x: 65, y: 1.5, z: 0 }, // Open 1 km² exploration east
      { id: 'sp_7', x: -65, y: 1.5, z: 0 }, // Open 1 km² exploration west
      { id: 'sp_8', x: 0, y: 1.5, z: 70 }, // Open 1 km² exploration south
    ],
  },

  room2_ascent: {
    id: 'room2_ascent',
    title: 'Sala 02 · Torre dos Moldes',
    subtitle: 'Ascensão & Sincronia Geométrica',
    worldHalfExtent: 500,
    spawn: { x: 0, y: 0.6, z: 18 },
    portal: { x: 0, y: 12.0, z: -24, nextRoom: 'room1_1km2' },
    blocks: [
      { id: 'r2_start', x: 0, y: 0.25, z: 18, w: 9, h: 0.5, d: 9, kind: 'block', color: 0xd9d2c5 },
      { id: 'r2_plat1', x: 0, y: 1.2, z: 6, w: 7, h: 2.4, d: 6, kind: 'block', color: 0xd2c7b6 },
      { id: 'r2_climb', x: -5, y: 5.5, z: -3, w: 2.4, h: 11, d: 7, kind: 'wall_climb', color: 0x4a8e7d },
      { id: 'r2_deck1', x: 0, y: 6.0, z: -3, w: 7, h: 1.0, d: 7, kind: 'block', color: 0xcbc0ae },
      { id: 'r2_deck2', x: 10, y: 8.5, z: -10, w: 8, h: 1.0, d: 8, kind: 'block', color: 0xcbc0ae },
      {
        id: 'r2_bridge',
        x: 0,
        y: 11.4,
        z: -14,
        w: 5.5,
        h: 0.6,
        d: 10,
        kind: 'bridge_hidden',
        color: 0x4e6bbf,
        puzzleId: 'r2_puz_star',
        active: false,
      },
      { id: 'r2_goal', x: 0, y: 11.5, z: -24, w: 10, h: 1.0, d: 9, kind: 'block', color: 0xd5cec0 },
    ],
    spikes: [
      { id: 'r2_spk1', x: 0, y: 2.4, z: 6, w: 2.4, d: 2.0, countX: 2, countZ: 2 },
    ],
    enemies: [
      {
        id: 'r2_en1',
        kind: 'pyramid_hopper',
        copyShape: 'triangle',
        startX: 10,
        startY: 9.0,
        startZ: -10,
        patrolAxis: 'x',
        patrolRange: 2.8,
        speed: 3.5,
      },
      {
        id: 'r2_en2',
        kind: 'cube_sentinel',
        copyShape: 'cube',
        startX: 0,
        startY: 6.5,
        startZ: -3,
        patrolAxis: 'z',
        patrolRange: 2.2,
        speed: 2.4,
      },
      {
        id: 'r2_en_spiky',
        kind: 'spiky_crawler',
        copyShape: 'triangle',
        startX: 0,
        startY: 0,
        startZ: 11.5,
        patrolAxis: 'x',
        patrolRange: 4.5,
        speed: 2.5,
      },
    ],
    totems: [
      { id: 'r2_tot_tri', shape: 'triangle', x: -3, y: 0.5, z: 18, label: 'Molde Triângulo' },
      { id: 'r2_tot_star', shape: 'star', x: 10, y: 9.0, z: -12, label: 'Molde Estrela' },
    ],
    // ── Encaixe perfeito: só a Estrela encaixa no buraco do topo
    puzzles: [
      {
        id: 'r2_puz_star',
        kind: 'shape_socket',
        x: 10,
        y: 10.1,
        z: -8,
        requiredShape: 'star',
        targetBridgeId: 'r2_bridge',
        label: 'Buraco Estrela do Topo',
      },
    ],
    sparks: [
      { id: 'r2_sp1', x: 0, y: 3.6, z: 6 },
      { id: 'r2_sp2', x: -5, y: 11.8, z: -3 },
      { id: 'r2_sp3', x: 10, y: 10.4, z: -10 },
      { id: 'r2_sp4', x: 0, y: 12.8, z: -14 },
    ],
  },

  room3_secret: {
    id: 'room3_secret',
    title: 'Sala 03 · Câmara Secreta',
    subtitle: 'O Quadrado na Parede',
    worldHalfExtent: 80, // 160m x 160m sealed chamber
    spawn: { x: 0, y: 0.6, z: 30 },
    portal: { x: 0, y: 1, z: -27, nextRoom: 'room1_1km2' },
    blocks: [
      // Ponto A spawn pedestal
      { id: 'r3_spawn_pad', x: 0, y: 0.25, z: 30, w: 8, h: 0.5, d: 8, kind: 'block', color: 0xe6d3b3 },

      // Degraus até o buraco quadrado (1.5m + 0.9m — todas as formas conseguem)
      { id: 'r3_step_low', x: 0, y: 0.45, z: 9, w: 8, h: 0.9, d: 4, kind: 'block', color: 0xdca977 },
      { id: 'r3_ledge', x: 0, y: 0.9, z: 3.5, w: 7, h: 1.8, d: 5, kind: 'block', color: 0xd18a56 },

      // PAREDE PRINCIPAL atravessando toda a câmara, com BURACO QUADRADO 3×3 (y 1.8 → 4.8)
      { id: 'r3_wall_l', x: -39.75, y: 5, z: 0, w: 76.5, h: 10, d: 2, kind: 'block', color: 0xb8a58c },
      { id: 'r3_wall_r', x: 39.75, y: 5, z: 0, w: 76.5, h: 10, d: 2, kind: 'block', color: 0xb8a58c },
      { id: 'r3_wall_bot', x: 0, y: 0.9, z: 0, w: 3, h: 1.8, d: 2, kind: 'block', color: 0xa8947c },
      { id: 'r3_wall_top', x: 0, y: 7.4, z: 0, w: 3, h: 5.2, d: 2, kind: 'block', color: 0xa8947c },

      // Antecâmara + parede selada com vãos de porta
      { id: 'r3_secwall_l', x: -40.625, y: 5, z: -10, w: 74.75, h: 10, d: 1.6, kind: 'block', color: 0xa8947c },
      { id: 'r3_secwall_r', x: 40.625, y: 5, z: -10, w: 74.75, h: 10, d: 1.6, kind: 'block', color: 0xa8947c },
      { id: 'r3_secwall_top', x: 0, y: 8.5, z: -10, w: 6.5, h: 3, d: 1.6, kind: 'block', color: 0xa8947c },

      // A PORTA SECRETA PESADA — levanta-se lentamente quando entras no buraco quadrado
      { id: 'r3_secret_door', x: 0, y: 3.5, z: -8.6, w: 6.5, h: 7, d: 1.2, kind: 'secret_door', color: 0x74604c, active: true },

      // Câmara oculta: altar com o portal (Ponto B)
      { id: 'r3_altar', x: 0, y: 0.5, z: -26, w: 10, h: 1, d: 8, kind: 'block', color: 0xe2cfb2 },

      // Marcadores monolíticos (Samakaka)
      { id: 'r3_obi_sw', x: -30, y: 7, z: 25, w: 4, h: 14, d: 4, kind: 'monolith', color: 0xc26c42 },
      { id: 'r3_obi_se', x: 30, y: 7, z: 25, w: 4, h: 14, d: 4, kind: 'monolith', color: 0xc26c42 },
      { id: 'r3_obi_nw', x: -30, y: 7, z: -42, w: 4, h: 14, d: 4, kind: 'monolith', color: 0x9e4b30 },
      { id: 'r3_obi_ne', x: 30, y: 7, z: -42, w: 4, h: 14, d: 4, kind: 'monolith', color: 0x9e4b30 },
    ],
    spikes: [
      { id: 'r3_spk_l', x: -14, y: 0, z: 12, w: 4, d: 3, countX: 3, countZ: 2 },
      { id: 'r3_spk_r', x: 14, y: 0, z: 12, w: 4, d: 3, countX: 3, countZ: 2 },
    ],
    enemies: [
      {
        id: 'r3_en_orb',
        kind: 'rolling_orb',
        copyShape: 'sphere',
        startX: 12,
        startY: 0,
        startZ: 16,
        patrolAxis: 'x',
        patrolRange: 8,
        speed: 4.5,
      },
      {
        id: 'r3_en_cube',
        kind: 'cube_sentinel',
        copyShape: 'cube',
        startX: 0,
        startY: 0,
        startZ: -20,
        patrolAxis: 'x',
        patrolRange: 6,
        speed: 2.6,
      },
    ],
    totems: [
      { id: 'r3_tot_sphere', shape: 'sphere', x: -6, y: 0, z: 30, label: 'Molde Esfera' },
      { id: 'r3_tot_cube', shape: 'cube', x: 6, y: 0, z: 30, label: 'Molde Cubo' },
      { id: 'r3_tot_star', shape: 'star', x: -7, y: 0, z: -24, label: 'Molde Estrela' },
    ],
    puzzles: [],
    secretDoor: {
      trigger: { x: 0, y: 3.3, z: 0, w: 3, h: 3, d: 2.6 },
      doorBlockId: 'r3_secret_door',
      label: 'Buraco Quadrado → Porta Secreta',
    },
    sparks: [
      { id: 'r3_sp1', x: 0, y: 2.6, z: 4 }, // Beiral do buraco quadrado
      { id: 'r3_sp2', x: 0, y: 1.5, z: -5 }, // Antecâmara
      { id: 'r3_sp3', x: 0, y: 2.3, z: -26 }, // Sobre o altar
      { id: 'r3_sp4', x: -6, y: 1.5, z: -18 }, // Câmara oculta
      { id: 'r3_sp5', x: 6, y: 1.5, z: -18 },
      { id: 'r3_sp6', x: 14, y: 1.5, z: 22 }, // Pátio frontal
    ],
  },
};
