// Queue indicator colors — muted, harmonious, same in both themes
export const QUEUE_COLOR = {
  'infra-core-queue':        '#7c6fcd',  // muted violet
  'win-legacy-queue':        '#c2803a',  // muted amber
  'linux-containers-queue':  '#3d87b0',  // muted steel-blue
  'network-io-queue':        '#b06292',  // muted mauve
  'db-workers-queue':        '#a88b2c',  // muted gold
}

export const QUEUE_SHORT = {
  'infra-core-queue':        'infra-core',
  'win-legacy-queue':        'win-legacy',
  'linux-containers-queue':  'linux-ctr',
  'network-io-queue':        'network-io',
  'db-workers-queue':        'db-workers',
}

export const DARK = {
  name: 'dark',
  // Surfaces — blue-tinted dark grays, not pure black
  bg:       '#0d1117',
  surface:  '#131a24',
  surface2: '#1b2333',
  border:   '#253047',
  // Text — warm white, not pure white
  textPrimary:   '#cdd5df',
  textSecondary: '#738099',
  textMuted:     '#445066',
  // Accent
  accent: '#5b8af5',
  // Node backgrounds — very subtle color hint only
  nodeBg: {
    SUCCESS: '#0c1a12',
    RUNNING: '#0c1422',
    FAILED:  '#1a0c0c',
    PENDING: '#131a24',
    SKIPPED: '#17140f',
  },
  // Status — muted, readable, not neon
  status: {
    SUCCESS: { bar: '#3a9660', text: '#5cbf84' },
    RUNNING: { bar: '#3d70e0', text: '#6b96f5' },
    FAILED:  { bar: '#c43d3d', text: '#e87070' },
    PENDING: { bar: '#445066', text: '#738099' },
    SKIPPED: { bar: '#6e6252', text: '#9c8e78' },
  },
  // Table status badge: [background, foreground]
  badge: {
    SUCCESS: ['#0f2418', '#5cbf84'],
    RUNNING: ['#0f1a30', '#6b96f5'],
    FAILED:  ['#280f0f', '#e87070'],
    PENDING: ['#1b2333', '#738099'],
    SKIPPED: ['#1e1a14', '#9c8e78'],
  },
  // ReactFlow canvas
  rfBg:          '#0d1117',
  rfGridColor:   '#1b2333',
  controlsBg:    '#131a24',
  controlsBorder:'#253047',
  controlsColor: '#738099',
}

export const LIGHT = {
  name: 'light',
  // Surfaces — warm off-white, not pure white
  bg:       '#f0f2f5',
  surface:  '#ffffff',
  surface2: '#eaedf2',
  border:   '#d0d6e0',
  // Text
  textPrimary:   '#1c2433',
  textSecondary: '#4a5878',
  textMuted:     '#8494a8',
  // Accent
  accent: '#2c5be8',
  // Node backgrounds — barely-there tints
  nodeBg: {
    SUCCESS: '#f4fbf7',
    RUNNING: '#f2f5ff',
    FAILED:  '#fff4f4',
    PENDING: '#f7f8fb',
    SKIPPED: '#faf8f5',
  },
  // Status — deep, legible, not garish
  status: {
    SUCCESS: { bar: '#2a7a4a', text: '#1d5c37' },
    RUNNING: { bar: '#2a56c4', text: '#1c3d8f' },
    FAILED:  { bar: '#b83232', text: '#7e1c1c' },
    PENDING: { bar: '#8494a8', text: '#4a5878' },
    SKIPPED: { bar: '#9a8a72', text: '#6b5e48' },
  },
  badge: {
    SUCCESS: ['#e6f5ec', '#1d5c37'],
    RUNNING: ['#e6edff', '#1c3d8f'],
    FAILED:  ['#ffe6e6', '#7e1c1c'],
    PENDING: ['#eaedf2', '#4a5878'],
    SKIPPED: ['#f5f0e8', '#6b5e48'],
  },
  rfBg:          '#f0f2f5',
  rfGridColor:   '#d0d6e0',
  controlsBg:    '#ffffff',
  controlsBorder:'#d0d6e0',
  controlsColor: '#4a5878',
}
