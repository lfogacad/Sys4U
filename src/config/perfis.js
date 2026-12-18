// ==============================================================
// MATRIZ DE PERMISSÕES (RBAC)
// Fonte única: usada pelo ModuloUTI e por qualquer modal que
// precise decidir quem edita o quê. Nunca redeclare em outro arquivo.
// ==============================================================

// --- MATRIZ DE PERMISSÕES (RBAC) ---
// Define o que cada perfil pode VER (views) e o que pode EDITAR (edits)
export const ROLE_PERMISSIONS = {
  "Desenvolvedor": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis", "management", "reception"],
    edits: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis", "management", "reception"],
    canSeeLeito11: true
  },
  "Diretor Administrativo": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis", "management", "reception"],
    edits: ["management", "reception"],
    canSeeLeito11: false
  },
  "Gerente de Enfermagem": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis", "management", "reception"],
    edits: ["management", "nursing", "tech", "hemodialysis", "reception"],
    canSeeLeito11: false
  },
  "RT da Fisioterapia": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis", "management", "reception"],
    edits: ["management", "physio"],
    canSeeLeito11: false
  },
  "CCIH UTI": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis", "management"],
    edits: ["management"],
    canSeeLeito11: false
  },
  "CCIH Geral": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis", "management"],
    edits: [], // Somente visualiza
    canSeeLeito11: false
  },
  "Médico": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis", "reception"],
    edits: ["medical", "nutri", "speech", "reception"],
    canSeeLeito11: false
  },
  "RT Médico": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis", "reception"],
    edits: ["management", "medical", "nutri", "speech", "reception"],
    canSeeLeito11: false
  },
  "Enfermeiro": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis", "reception"],
    edits: ["nursing", "tech", "hemodialysis", "reception"],
    canSeeLeito11: false
  },
  "Fisioterapeuta": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis"],
    edits: ["physio"],
    canSeeLeito11: false
  },
  "Nutricionista": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis"],
    edits: ["nutri"],
    canSeeLeito11: false
  },
  "Fonoaudiólogo": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis"],
    edits: ["speech"],
    canSeeLeito11: false
  },
  // 👇 NOVO PERFIL ADICIONADO AQUI
  "Psicólogo": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis"],
    edits: ["psychology"],
    canSeeLeito11: false
  },
  "Téc. em Enf.": {
    views: ["overview", "tech", "hemodialysis"],
    edits: ["tech", "hemodialysis"],
    canSeeLeito11: false
  },
  "Nefrologista": {
    views: ["overview", "medical", "nursing", "physio", "nutri", "speech", "psychology", "tech", "hemodialysis"],
    edits: ["hemodialysis"],
    canSeeLeito11: false
  },
  "Motorista": {
    views: [],
    edits: [],
    canSeeLeito11: false
  },
  "Central de Nutrição": {
    views: [],
    edits: [],
    canSeeLeito11: false
  },
  "Administrativo": {
    views: [],
    edits: [],
    canSeeLeito11: false
  },
  "Farmácia": {
    views: [],
    edits: [],
    canSeeLeito11: false
  },
  "Gerência de Farmácia": {
    views: [],
    edits: [],
    canSeeLeito11: false
  }
};