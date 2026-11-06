#!/usr/bin/env node
/**
 * checklist.js — Generate funder-specific application checklists
 * 
 * Usage:
 *   node bin/checklist.js <edge-id>
 *   node bin/checklist.js --template nlnet-pet
 * 
 * v2: Reads from opportunity.funderProfile.applicationTemplate if available
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const EDGES_DIR = path.join(ROOT, 'project_opportunity');
const OPPORTUNITIES_DIR = path.join(ROOT, 'opportunities');
const TEMPLATES_DIR = path.join(ROOT, 'project_opportunity', '_templates');

function readJson(filePath) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return null; }
}

function loadEdge(edgeId) {
  return readJson(path.join(EDGES_DIR, edgeId, 'data.json'));
}

function loadOpportunity(opportunityId) {
  return readJson(path.join(OPPORTUNITIES_DIR, opportunityId, 'data.json'));
}

function loadTemplate(funder) {
  const templateDir = path.join(TEMPLATES_DIR, funder);
  if (!fs.existsSync(templateDir)) return null;
  const files = fs.readdirSync(templateDir);
  const template = {};
  for (const f of files) {
    template[f] = fs.readFileSync(path.join(templateDir, f), 'utf8');
  }
  return template;
}



function computeFitStrength(fitAnalysis) {
  if (!fitAnalysis || typeof fitAnalysis !== 'object') return '—';
  const dims = ['technicalAlignment', 'missionAlignment', 'communityFit', 'timelineFeasibility', 'resourceMatch', 'differentiation'];
  const classWeight = { measured: 4, observed: 3, hypothesized: 2, asserted: 1 };
  const weights = dims.map(d => classWeight[fitAnalysis[d]?.evidenceClass] || 0).filter(w => w > 0);
  if (weights.length === 0) return '—';
  const avg = weights.reduce((a, b) => a + b, 0) / weights.length;
  return Math.round((avg / 4) * 100) + '%';
}

const FUNDER_CHECKLISTS = {
  'nlnet': {
    name: 'NLnet Foundation',
    required: [
      'Project description (max 2 pages)',
      'Work plan with milestones',
      'Budget breakdown (personnel, travel, equipment, other)',
      'Team CVs / biosketches',
      'Open source license confirmation (MIT/BSD/Apache/GPL)',
      'Sustainability plan (post-grant maintenance)',
      'Dissemination plan (blog, talks, docs)',
      'Risk assessment',
    ],
    niceToHave: [
      'Letters of support from community/users',
      'Prior NLnet grant references',
      'Demo / prototype evidence',
      'Interoperability demo with existing tools',
    ],
  },
  'mozilla': {
    name: 'Mozilla Open Source Support (MOSS)',
    required: [
      'Project description aligned with Mozilla mission',
      'Community health metrics (contributors, issue response, governance)',
      'Open source license (MPL 2.0 preferred, MIT/BSD/Apache OK)',
      'Diversity & inclusion statement',
      'Budget: personnel, contractor, travel, equipment',
      'Sustainability plan',
      'Code of conduct link',
    ],
    niceToHave: [
      'Local-first / privacy-by-design evidence',
      'Accessibility compliance (WCAG)',
      'Firefox / Mozilla ecosystem integration',
      'User testimonials / case studies',
    ],
  },
  'nsf-sbir': {
    name: 'NSF SBIR/STTR',
    required: [
      'Project Suitability Assessment (5-page) — submit first!',
      'Technical innovation description',
      'Commercialization plan (market, IP, go-to-market)',
      'Broader impacts (societal benefit, education, diversity)',
      'Detailed budget (personnel, equipment, travel, materials, indirect ≤30%)',
      'PI / Co-PI biosketches (NSF format)',
      'Facilities & equipment description',
      'Data management plan',
      'Letters of support (commercial, academic)',
    ],
    niceToHave: [
      'Phase I proof-of-concept data',
      'Customer discovery evidence (interviews, LOIs)',
      'IP strategy (patents, trade secrets, open source)',
      'Team includes business/commercial expertise',
    ],
  },
  'ngi-zero': {
    name: 'NGI Zero PET (NLnet / EU)',
    required: [
      'EU entity or EU-based collaborator (mandatory)',
      'Contribution to internet standards (NIPs, IETF drafts)',
      'GDPR compliance documentation',
      'Technical architecture with privacy-by-design',
      'Open source license (MIT/BSD/Apache/GPL)',
      'Budget: personnel, travel, subcontracting, equipment',
      'Dissemination: standards bodies, conferences, open repos',
      'Sustainability plan',
    ],
    niceToHave: [
      'Running EU-hosted infrastructure (relays, nodes)',
      'Interoperability test results with other implementations',
      'Formal specification documents',
      'Academic publication plan',
    ],
  },
  'openphil': {
    name: 'Open Philanthropy AI Safety',
    required: [
      'Theory of change (how this reduces existential risk)',
      'Technical approach with safety guarantees',
      'Scaling plan (does architecture hold under capability increase?)',
      'Red-team / evaluation plan',
      'Publication plan (peer-reviewed venues)',
      'Budget: researchers, engineers, compute, operations',
      'Governance / oversight structure',
      'Team track record in AI safety',
    ],
    niceToHave: [
      'Formal verification artifacts',
      'Collaboration with other safety orgs',
      'Open-source tooling for community',
      'Benchmarks / evals released',
    ],
  },
  'sloan': {
    name: 'Sloan Foundation Scientific Software',
    required: [
      'Software sustainability plan (governance, bus factor, maintenance)',
      'Community adoption evidence (users, citations, contributors)',
      'Interoperability with ecosystem (PyTorch, JAX, etc.)',
      'Documentation: API ref, tutorials, architecture decisions',
      'Open source license (BSD/MIT/Apache preferred)',
      'Budget: core team, community management, infrastructure',
      'Diversity & inclusion in contributor community',
    ],
    niceToHave: [
      'Steering committee / governance model',
      'Release calendar / LTS policy',
      'Educational materials / workshops',
      'Downstream dependent projects',
    ],
  },
  'doe': {
    name: 'DOE SBIR/STTR',
    required: [
      'Technical innovation relevant to DOE mission',
      'Commercialization plan for energy sector',
      'Phase I feasibility demonstration',
      'Budget: personnel, equipment, materials, travel, indirect',
      'PI biosketch, facilities, current/pending support',
      'Data management plan',
      'Letters of support (industry, national lab, utility)',
    ],
    niceToHave: [
      'Pilot customer in energy sector (utility, grid operator)',
      'Testbed / demonstration site access',
      'Tech-to-market plan (licensing, startup, partnership)',
    ],
  },
};

function detectFunder(edge) {
  const oppData = loadOpportunity(edge.opportunity);
  if (!oppData) return null;
  
  const funder = (oppData.funder || '').toLowerCase();
  if (funder.includes('nlnet')) return 'nlnet';
  if (funder.includes('mozilla')) return 'mozilla';
  if (funder.includes('national science') || funder.includes('nsf')) return 'nsf-sbir';
  if (funder.includes('ngi') || funder.includes('eu ngi')) return 'ngi-zero';
  if (funder.includes('open phil')) return 'openphil';
  if (funder.includes('sloan')) return 'sloan';
  if (funder.includes('energy') || funder.includes('doe')) return 'doe';
  return null;
}

function getChecklistFromOpportunity(oppData) {
  // v2: Read from applicationTemplate
  const at = oppData?.applicationTemplate;
  if (!at) return null;
  
  const required = [];
  const niceToHave = [];
  
  if (at.sections) {
    for (const section of at.sections) {
      const item = `${section.name}${section.maxWords ? ` (max ${section.maxWords} words)` : ''}${section.format ? ` [format: ${section.format}]` : ''}`;
      if (section.required) required.push(item);
      else niceToHave.push(item);
    }
  }
  if (at.attachments) {
    for (const attachment of at.attachments) {
      required.push(`Attachment: ${attachment}`);
    }
  }
  
  // Add funderProfile items if available
  const fp = oppData?.funderProfile;
  if (fp) {
    if (fp.eligibility) {
      if (fp.eligibility.entityRequired) required.push('Legal entity registration (required by funder)');
      if (fp.eligibility.euEntityPreferred) required.push('EU entity or EU-based collaborator');
      if (fp.eligibility.licenseRequirement) required.push(`License requirement: ${fp.eligibility.licenseRequirement}`);
    }
    if (fp.budgetCategories) {
      for (const cat of fp.budgetCategories) {
        required.push(`Budget: ${cat.category}${cat.required ? ' (required)' : ''}${cat.maxPercent ? ` ≤${cat.maxPercent}%` : ''}`);
      }
    }
    if (fp.deliverables) {
      for (const del of fp.deliverables) {
        required.push(`Deliverable: ${del.type}${del.required ? ' (required)' : ''}${del.description ? ` — ${del.description}` : ''}`);
      }
    }
  }
  
  return { required, niceToHave };
}

function generateChecklist(edgeId) {
  const edge = loadEdge(edgeId);
  if (!edge) {
    console.error(`Edge "${edgeId}" not found`);
    process.exit(1);
  }

  const oppData = loadOpportunity(edge.opportunity);
  const projData = readJson(path.join(ROOT, 'projects', edge.project, 'data.json'));

  // Try v2 checklist first
  let checklist = getChecklistFromOpportunity(oppData);
  let checklistSource = 'v2 (opportunity.applicationTemplate)';
  
  // Fallback to hardcoded
  if (!checklist || (checklist.required.length === 0 && checklist.niceToHave.length === 0)) {
    const funderKey = detectFunder(edge);
    const funderChecklist = funderKey ? FUNDER_CHECKLISTS[funderKey] : null;
    if (funderChecklist) {
      checklist = { required: funderChecklist.required, niceToHave: funderChecklist.niceToHave };
      checklistSource = funderChecklist.name;
    }
  }

  console.log(`════════════════════════════════════════════════════`);
  console.log(`APPLICATION CHECKLIST`);
  console.log(`════════════════════════════════════════════════════\n`);
  console.log(`Edge:        ${edge.id}`);
  console.log(`Project:     ${projData?.name || edge.project}`);
  console.log(`Opportunity: ${oppData?.name || edge.opportunity}`);
  console.log(`Funder:      ${oppData?.funder || 'Unknown'}`);
  console.log(`Deadline:    ${oppData?.deadline || 'rolling'}`);
  console.log(`Fit:         ${computeFitStrength(edge.fitAnalysis)}`);
  console.log(`Progress:    ${edge.progress || 'discovered'}`);
  console.log(`Checklist:   ${checklistSource}\n`);

  if (checklist) {
    console.log(`── Required ────────────────────────────────────────`);
    for (const item of checklist.required) console.log(`  [ ] ${item}`);
    if (checklist.niceToHave?.length) {
      console.log(`\n── Nice to Have ───────────────────────────────────`);
      for (const item of checklist.niceToHave) console.log(`  [ ] ${item}`);
    }
  } else {
    console.log('⚠ No checklist available. Generic items:');
    console.log('  [ ] Narrative / project description');
    console.log('  [ ] Work plan with milestones');
    console.log('  [ ] Budget breakdown');
    console.log('  [ ] Team biosketches');
    console.log('  [ ] Sustainability plan');
    console.log('  [ ] Open source license confirmation');
  }

  // Edge-specific items from data
  if (edge.conditions?.length) {
    console.log('\n── Edge-Specific Conditions ────────────────────');
    for (const c of edge.conditions) console.log(`  [ ] ${c}`);
  }
  if (edge.gaps?.length) {
    console.log('\n── Known Gaps to Address ───────────────────────');
    for (const g of edge.gaps) console.log(`  [ ] ${g}`);
  }
  if (edge.workPackages?.length) {
    console.log('\n── Proposed Work Packages ──────────────────────');
    for (const wp of edge.workPackages) {
      const status = wp.status ? ` [${wp.status}]` : '';
      console.log(`  [ ] ${wp.name} (${wp.durationMonths} mo)${status}: ${wp.focus}`);
    }
  }
  if (edge.riskAssessment?.length) {
    console.log('\n── Risks (from edge.riskAssessment) ────────────');
    for (const r of edge.riskAssessment) {
      console.log(`  [ ] ${r.risk} (likelihood: ${r.likelihood}, impact: ${r.impact}) — ${r.mitigation}`);
    }
  }
  if (edge.milestones?.length) {
    console.log('\n── Milestones ───────────────────────────────────');
    for (const m of edge.milestones) {
      const deps = m.dependencies?.length ? ` (deps: ${m.dependencies.join(', ')})` : '';
      console.log(`  [ ] ${m.id}: ${m.name} — due ${m.targetDate} [${m.status}]${deps}`);
    }
  }

  console.log('\n════════════════════════════════════════════════════');
  const draftsDir = path.join(EDGES_DIR, edgeId, 'drafts');
  if (fs.existsSync(draftsDir)) {
    const drafts = fs.readdirSync(draftsDir);
    if (drafts.length) {
      console.log('Existing drafts:');
      for (const d of drafts) console.log(`  drafts/${d}`);
    } else {
      console.log('No drafts yet. Create drafts in project_opportunity/' + edgeId + '/drafts/');
    }
  }
}

const args = process.argv.slice(2);
if (args[0] === '--template') {
  const funder = args[1];
  if (!funder) {
    console.error('Usage: checklist --template <funder-key>');
    console.error('Keys: nlnet, mozilla, nsf-sbir, ngi-zero, openphil, sloan, doe');
    process.exit(1);
  }
  const checklist = FUNDER_CHECKLISTS[funder];
  if (!checklist) {
    console.error(`Unknown funder: ${funder}`);
    process.exit(1);
  }
  console.log(`═══════════════════════════════════════════`);
  console.log(`${checklist.name} Application Checklist`);
  console.log(`═══════════════════════════════════════════\n`);
  console.log('REQUIRED:');
  for (const item of checklist.required) console.log(`  [ ] ${item}`);
  console.log('\nNICE TO HAVE:');
  for (const item of checklist.niceToHave) console.log(`  [ ] ${item}`);
} else {
  const edgeId = args[0];
  if (!edgeId) {
    console.error('Usage: checklist <edge-id>');
    console.error('       checklist --template <funder-key>');
    process.exit(1);
  }
  generateChecklist(edgeId);
}