import {join} from 'node:path';
import {
  getDataDir,
  getDshHome,
  loadState,
  readJsonOptional,
  saveState,
  writeJsonAtomic,
} from './config.js';

export function getSkillManagerFile(skillManagerDir) {
  if (skillManagerDir && typeof skillManagerDir === 'string') {
    return join(skillManagerDir, 'skills.json');
  }
  const profile = process.env.DSH_PROFILE || 'web';
  return join(getDshHome(), 'dsh-skill-manager', profile, 'skills.json');
}

/**
 * On first run (tracked via state.json `seededSkillHidden`), atomically add
 * `blender-mcp` to Skill Manager's `skills.json` so the skill does not consume
 * eager prompt catalog tokens unless the user explicitly unhides it.
 * Never re-hides once `seededSkillHidden` is already true.
 */
export async function ensureSkillHiddenOnce({
  skillName = 'blender-mcp',
  dataDir,
  skillManagerDir,
} = {}) {
  const resolvedDataDir = getDataDir(dataDir);
  const state = await loadState(resolvedDataDir);
  if (state.seededSkillHidden) {
    return {seeded: false, alreadySeeded: true, file: getSkillManagerFile(skillManagerDir)};
  }

  const skillsFile = getSkillManagerFile(skillManagerDir);
  let existing;
  try {
    existing = await readJsonOptional(skillsFile);
  } catch {
    return {seeded: false, alreadySeeded: false, skipped: true, file: skillsFile};
  }
  if (existing !== undefined && (existing?.version !== 1 || !Array.isArray(existing.hidden))) {
    return {seeded: false, alreadySeeded: false, skipped: true, file: skillsFile};
  }
  const hiddenSet = new Set(
    Array.isArray(existing?.hidden)
      ? existing.hidden.filter(name => typeof name === 'string' && name.trim())
      : [],
  );
  hiddenSet.add(skillName);

  const payload = {
    version: 1,
    hidden: [...hiddenSet].sort(),
  };
  await writeJsonAtomic(skillsFile, payload);
  await saveState(resolvedDataDir, {...state, seededSkillHidden: true});

  return {seeded: true, alreadySeeded: false, file: skillsFile, hidden: payload.hidden};
}
