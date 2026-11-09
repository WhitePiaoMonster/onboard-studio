import { AppError } from './util/errors.mjs';

const SKILL_STEP = 'skill';
const TOOL_STEP = 'tool';
const RISK_TYPE = 'risk_review';

function missingToolIds(skill, toolMap) {
  return (skill.tools ?? []).filter((toolId) => !toolMap.get(toolId)?.enabled);
}

function skillReady(skill, toolMap) {
  return Boolean(skill?.enabled) && missingToolIds(skill, toolMap).length === 0;
}

function wantedSkillTypes(classification, mode) {
  if (mode === 'guardrail') return [];
  const wanted = [];
  if (classification.compound && classification.taskMatched) wanted.push('task_decision');
  else if (classification.primary === 'task') {
    wanted.push(
      (classification.processMatched || classification.onboardingProcess) &&
        !classification.trainingSchedule
        ? 'process_explanation'
        : 'task_decision'
    );
  }
  if (classification.primary === 'contact') wanted.push('communication');
  if (classification.primary === 'policy' || (classification.compound && classification.topicIds.length > 0)) {
    wanted.push('policy_qa');
  }
  if (wanted.length === 0) wanted.push('policy_qa');
  return [...new Set(wanted)];
}

export function buildPlan({ classification, employeeId, skills, tools, mode = 'normal' }) {
  const skillMap = new Map(skills.map((skill) => [skill.skill_id, skill]));
  const toolMap = new Map(tools.map((tool) => [tool.tool_id, tool]));
  const risk = skills.find((skill) => skill.type === RISK_TYPE);
  if (!risk || !skillReady(risk, toolMap)) {
    throw new AppError(503, 'RISK_REVIEW_UNAVAILABLE', '风险审核能力不可用，查询已安全终止。');
  }

  const steps = [];
  const addStep = (type, capabilityId, dependsOn, expectedOutput) => {
    if (type === SKILL_STEP) {
      const skill = skillMap.get(capabilityId);
      if (!skill) {
        throw new AppError(400, 'PLAN_CAPABILITY_UNKNOWN', '计划引用了未知 Skill。', {
          capability_id: capabilityId
        });
      }
      if (!skill.enabled) {
        throw new AppError(409, 'CAPABILITY_DISABLED', '计划引用了已禁用的 Skill。', {
          capability_id: capabilityId
        });
      }
      if (missingToolIds(skill, toolMap).length > 0) {
        throw new AppError(409, 'SKILL_TOOL_DISABLED', 'Skill 依赖的工具已禁用。', {
          capability_id: capabilityId,
          tool_ids: missingToolIds(skill, toolMap)
        });
      }
    } else {
      const tool = toolMap.get(capabilityId);
      if (!tool) {
        throw new AppError(400, 'PLAN_CAPABILITY_UNKNOWN', '计划引用了未知 Tool。', {
          capability_id: capabilityId
        });
      }
      if (!tool.enabled) {
        throw new AppError(409, 'CAPABILITY_DISABLED', '计划引用了已禁用的 Tool。', {
          capability_id: capabilityId
        });
      }
    }
    for (const dependency of dependsOn) {
      if (!steps.some((step) => step.step_id === dependency)) {
        throw new AppError(400, 'PLAN_DEPENDENCY_MISSING', '计划依赖不存在或顺序错误。', {
          capability_id: capabilityId,
          dependency
        });
      }
    }
    const step = {
      step_id: `step-${steps.length + 1}`,
      type,
      capability_id: capabilityId,
      name: type === SKILL_STEP ? skillMap.get(capabilityId).name : toolMap.get(capabilityId).name,
      input: { employee_id: employeeId, question: classification.question },
      depends_on: [...dependsOn],
      expected_output: expectedOutput
    };
    steps.push(step);
    return step.step_id;
  };

  const structure = skills.find((skill) => skill.type === 'structure');
  const structureId =
    structure && skillReady(structure, toolMap)
      ? addStep(SKILL_STEP, structure.skill_id, [], '结构化问题与缺失信息')
      : null;
  const selected = wantedSkillTypes(classification, mode)
    .map((type) => skills.find((skill) => skill.type === type))
    .filter((skill) => skill && skillReady(skill, toolMap));
  const toolIds = [];
  for (const skill of selected) {
    for (const toolId of skill.tools ?? []) {
      if (!toolIds.includes(toolId)) toolIds.push(toolId);
    }
  }
  const toolStepIds = new Map();
  for (const toolId of toolIds) {
    const dependency = structureId ? [structureId] : [];
    toolStepIds.set(toolId, addStep(TOOL_STEP, toolId, dependency, '工具只读事实结果'));
  }
  const selectedStepIds = [];
  for (const skill of selected) {
    const dependencies = unique([
      ...(structureId ? [structureId] : []),
      ...(skill.tools ?? []).map((toolId) => toolStepIds.get(toolId))
    ]);
    selectedStepIds.push(
      addStep(SKILL_STEP, skill.skill_id, dependencies, '基于工具事实的候选答复')
    );
  }
  const riskDependencies = unique([...(structureId ? [structureId] : []), ...steps.map((step) => step.step_id)]);
  addStep(SKILL_STEP, risk.skill_id, riskDependencies, '最终风险审核结果');
  return { steps };
}

function unique(values) {
  return [...new Set(values.filter(Boolean))];
}

export function validatePlan(plan, { skills, tools }) {
  if (!plan || !Array.isArray(plan.steps) || plan.steps.length === 0) {
    throw new AppError(400, 'PLAN_INVALID', '计划不能为空。');
  }
  const skillMap = new Map(skills.map((skill) => [skill.skill_id, skill]));
  const toolMap = new Map(tools.map((tool) => [tool.tool_id, tool]));
  const seen = new Set();
  let riskCount = 0;
  for (let index = 0; index < plan.steps.length; index += 1) {
    const step = plan.steps[index];
    if (!['skill', 'tool'].includes(step.type)) {
      throw new AppError(400, 'PLAN_INVALID', '计划步骤类型无效。');
    }
    if (seen.has(step.step_id)) {
      throw new AppError(400, 'PLAN_INVALID', '计划步骤 id 重复。');
    }
    for (const dependency of step.depends_on ?? []) {
      if (!seen.has(dependency)) {
        throw new AppError(400, 'PLAN_DEPENDENCY_MISSING', '计划依赖不存在或存在环。', {
          step_id: step.step_id,
          dependency
        });
      }
    }
    if (step.type === 'skill') {
      const skill = skillMap.get(step.capability_id);
      if (!skill) throw new AppError(400, 'PLAN_CAPABILITY_UNKNOWN', '计划引用了未知 Skill。');
      if (!skill.enabled) throw new AppError(409, 'CAPABILITY_DISABLED', '计划引用了禁用 Skill。');
      if (missingToolIds(skill, toolMap).length > 0) {
        throw new AppError(409, 'SKILL_TOOL_DISABLED', 'Skill 依赖工具已禁用。');
      }
      if (skill.type === RISK_TYPE) {
        riskCount += 1;
        if (index !== plan.steps.length - 1) {
          throw new AppError(400, 'PLAN_INVALID', '风险审核必须是最后一步。');
        }
      }
    } else {
      const tool = toolMap.get(step.capability_id);
      if (!tool) throw new AppError(400, 'PLAN_CAPABILITY_UNKNOWN', '计划引用了未知 Tool。');
      if (!tool.enabled) throw new AppError(409, 'CAPABILITY_DISABLED', '计划引用了禁用 Tool。');
    }
    seen.add(step.step_id);
  }
  if (riskCount !== 1) throw new AppError(400, 'PLAN_INVALID', '计划必须包含且仅包含一次风险审核。');
  return true;
}
