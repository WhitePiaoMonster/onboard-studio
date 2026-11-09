import { join } from 'node:path';
import { readJsonFile, atomicWriteJson } from './json-store.mjs';
import { AppError } from '../util/errors.mjs';
import { codePointLength } from '../util/text.mjs';

const SKILL_TYPES = new Set([
  'structure',
  'task_decision',
  'process_explanation',
  'policy_qa',
  'communication',
  'risk_review'
]);

const EDITABLE_SKILL_FIELDS = new Set(['name', 'description', 'prompt', 'model', 'enabled']);
const EDITABLE_MODEL_FIELDS = new Set(['name', 'temperature', 'max_tokens']);
const EDITABLE_TOOL_FIELDS = new Set(['enabled']);

function assert(condition, message, details = null) {
  if (!condition) throw new AppError(400, 'CONFIG_INVALID', message, details);
}

function assertString(value, field, { min = 0, max = 4000 } = {}) {
  assert(typeof value === 'string', `${field} 必须是字符串。`, { field });
  const length = codePointLength(value);
  assert(length >= min && length <= max, `${field} 长度必须在 ${min}-${max} 之间。`, {
    field,
    length
  });
}

function validateModel(model, field) {
  assert(model && typeof model === 'object' && !Array.isArray(model), `${field} 必须是对象。`, {
    field
  });
  assertString(model.name ?? '', `${field}.name`, { max: 80 });
  assert(
    typeof model.temperature === 'number' &&
      Number.isFinite(model.temperature) &&
      model.temperature >= 0 &&
      model.temperature <= 2,
    `${field}.temperature 必须在 0-2 之间。`,
    { field: `${field}.temperature` }
  );
  assert(
    Number.isInteger(model.max_tokens) && model.max_tokens >= 1 && model.max_tokens <= 8192,
    `${field}.max_tokens 必须是 1-8192 的整数。`,
    { field: `${field}.max_tokens` }
  );
}

function validateSkill(skill, toolIds) {
  assert(skill && typeof skill === 'object', 'Skill 必须是对象。');
  assertString(skill.skill_id ?? '', 'skill_id', { min: 3, max: 80 });
  assert(/^skill-[a-z0-9-]+$/.test(skill.skill_id), 'skill_id 格式无效。', {
    field: 'skill_id',
    value: skill.skill_id
  });
  assert(SKILL_TYPES.has(skill.type), 'Skill type 不在六类白名单内。', {
    field: 'type',
    value: skill.type
  });
  assertString(skill.name, `${skill.skill_id}.name`, { min: 1, max: 80 });
  assertString(skill.description, `${skill.skill_id}.description`, { min: 1, max: 400 });
  assertString(skill.prompt, `${skill.skill_id}.prompt`, { min: 1, max: 6000 });
  validateModel(skill.model, `${skill.skill_id}.model`);
  assert(
    Number.isInteger(skill.timeout_ms) && skill.timeout_ms >= 100 && skill.timeout_ms <= 60000,
    `${skill.skill_id}.timeout_ms 必须是 100-60000 的整数。`
  );
  assert(Array.isArray(skill.tools), `${skill.skill_id}.tools 必须是数组。`);
  for (const toolId of skill.tools) {
    assert(toolIds.has(toolId), `${skill.skill_id}.tools 引用了未注册工具。`, {
      field: `${skill.skill_id}.tools`,
      tool_id: toolId
    });
  }
  assert(typeof skill.enabled === 'boolean', `${skill.skill_id}.enabled 必须是布尔值。`);
}

function validateTool(tool) {
  assert(tool && typeof tool === 'object', 'Tool 必须是对象。');
  assertString(tool.tool_id ?? '', 'tool_id', { min: 3, max: 80 });
  assert(/^tool-[a-z0-9-]+$/.test(tool.tool_id), 'tool_id 格式无效。', {
    field: 'tool_id',
    value: tool.tool_id
  });
  assertString(tool.name, `${tool.tool_id}.name`, { min: 1, max: 80 });
  assertString(tool.description, `${tool.tool_id}.description`, { min: 1, max: 400 });
  assertString(tool.handler, `${tool.tool_id}.handler`, { min: 3, max: 80 });
  assert(typeof tool.enabled === 'boolean', `${tool.tool_id}.enabled 必须是布尔值。`);
}

function mergeOverride(base, override) {
  return {
    ...base,
    ...override,
    model: {
      ...(base.model ?? {}),
      ...(override.model ?? {})
    },
    tools: Array.isArray(override.tools) ? override.tools : base.tools
  };
}

export class ConfigStore {
  constructor({ rootDir, runtimeDir = null, now = () => new Date() }) {
    this.rootDir = rootDir;
    this.requestedRuntimeDir = runtimeDir;
    this.now = now;
    this.app = null;
    this.plan = null;
    this.guardrails = null;
    this.skills = [];
    this.tools = [];
    this.skillTests = {};
    this.runtimeDir = null;
    this.mutationQueue = Promise.resolve();
  }

  enqueueMutation(task) {
    const run = this.mutationQueue.then(task, task);
    this.mutationQueue = run.catch(() => undefined);
    return run;
  }

  async load() {
    const configDir = join(this.rootDir, 'config');
    this.app = await readJsonFile(join(configDir, 'app.json'), null);
    if (!this.app) throw new AppError(500, 'CONFIG_MISSING', '缺少 config/app.json。');
    this.plan = await readJsonFile(join(configDir, 'plan.json'), null);
    this.guardrails = await readJsonFile(join(configDir, 'guardrails.json'), null);
    const skillConfig = await readJsonFile(join(configDir, 'skills.json'), null);
    const toolConfig = await readJsonFile(join(configDir, 'tools.json'), null);
    if (!this.plan || !this.guardrails || !skillConfig || !toolConfig) {
      throw new AppError(500, 'CONFIG_MISSING', '缺少必要配置文件。');
    }

    this.runtimeDir =
      this.requestedRuntimeDir || join(this.rootDir, this.app.runtime_dir || 'data/runtime');

    this.validateApp();
    this.validatePlan();
    this.validateGuardrails();

    const tools = toolConfig.tools;
    assert(Array.isArray(tools) && tools.length === 6, '必须注册 6 个 Tool。', {
      count: Array.isArray(tools) ? tools.length : 0
    });
    const toolIds = new Set();
    for (const tool of tools) {
      validateTool(tool);
      assert(!toolIds.has(tool.tool_id), 'Tool id 重复。', { tool_id: tool.tool_id });
      toolIds.add(tool.tool_id);
    }
    this.tools = tools;

    const skills = skillConfig.skills;
    assert(Array.isArray(skills) && skills.length === 6, '必须配置 6 个 Skill。', {
      count: Array.isArray(skills) ? skills.length : 0
    });
    const skillIds = new Set();
    const skillTypes = new Set();
    for (const skill of skills) {
      validateSkill(skill, toolIds);
      assert(!skillIds.has(skill.skill_id), 'Skill id 重复。', { skill_id: skill.skill_id });
      assert(!skillTypes.has(skill.type), 'Skill 类型重复。', { type: skill.type });
      skillIds.add(skill.skill_id);
      skillTypes.add(skill.type);
    }
    this.skills = skills;

    await this.loadRuntimeOverrides();
    this.skillTests = await readJsonFile(join(this.runtimeDir, 'skill-tests.json'), {});
    if (!this.skillTests || typeof this.skillTests !== 'object') this.skillTests = {};
    return this;
  }

  validateApp() {
    assertString(this.app.app_name, 'app_name', { min: 1, max: 120 });
    assertString(this.app.version, 'version', { min: 1, max: 40 });
    assertString(this.app.host, 'host', { min: 7, max: 80 });
    assert(
      Number.isInteger(this.app.port) && this.app.port >= 1 && this.app.port <= 65535,
      'port 必须是 1-65535 的整数。'
    );
    assertString(this.app.policy_db_path, 'policy_db_path', { min: 1, max: 300 });
    assertString(this.app.public_dir, 'public_dir', { min: 1, max: 100 });
    assert(
      this.app.limits &&
        Number.isInteger(this.app.limits.body_bytes) &&
        this.app.limits.body_bytes >= 1024 &&
        this.app.limits.body_bytes <= 1048576,
      'limits.body_bytes 必须是 1024-1048576 的整数。'
    );
    assert(
      Number.isInteger(this.app.limits.question_chars) &&
        this.app.limits.question_chars >= 20 &&
        this.app.limits.question_chars <= 10000,
      'limits.question_chars 必须是 20-10000 的整数。'
    );
  }

  validatePlan() {
    assert(Array.isArray(this.plan.phases) && this.plan.phases.length === 4, 'Plan 必须包含 4 个阶段。');
    const ids = new Set();
    for (const phase of this.plan.phases) {
      assertString(phase.phase, 'phases[].phase', { min: 1, max: 40 });
      assertString(phase.name, 'phases[].name', { min: 1, max: 40 });
      assert(!ids.has(phase.phase), 'Plan 阶段重复。', { phase: phase.phase });
      ids.add(phase.phase);
      assert(Number.isInteger(phase.order) && phase.order >= 1, 'phases[].order 必须是正整数。');
      assert(Number.isInteger(phase.due_day) && phase.due_day >= 1, 'phases[].due_day 必须是正整数。');
    }
    assert(
      this.plan.compliance_sign_status === 'pending_hr_confirmation',
      '合规签收默认状态必须是 pending_hr_confirmation。'
    );
  }

  validateGuardrails() {
    const guardrails = this.guardrails;
    assert(
      typeof guardrails.min_retrieval_score === 'number' &&
        guardrails.min_retrieval_score >= 0 &&
        guardrails.min_retrieval_score <= 1,
      'min_retrieval_score 必须在 0-1 之间。'
    );
    assert(Array.isArray(guardrails.placeholder_tokens), 'placeholder_tokens 必须是数组。');
    assertString(guardrails.disclaimer, 'disclaimer', { min: 1, max: 300 });
    assertString(guardrails.uncovered_message, 'uncovered_message', { min: 1, max: 400 });
    assertString(guardrails.privacy_message, 'privacy_message', { min: 1, max: 400 });
    assertString(guardrails.capability_message, 'capability_message', { min: 1, max: 400 });
    assertString(guardrails.transfer_message, 'transfer_message', { min: 1, max: 400 });
  }

  async loadRuntimeOverrides() {
    const skillOverride = await readJsonFile(join(this.runtimeDir, 'skills.json'), null);
    if (skillOverride) {
      const overrides = Array.isArray(skillOverride) ? skillOverride : skillOverride.skills;
      assert(Array.isArray(overrides), 'runtime skills.json 格式无效。');
      const byId = new Map(this.skills.map((skill) => [skill.skill_id, skill]));
      for (const override of overrides) {
        const base = byId.get(override?.skill_id);
        assert(base, '运行时 Skill 覆盖引用了未知 skill_id。', {
          skill_id: override?.skill_id
        });
        byId.set(base.skill_id, mergeOverride(base, override));
      }
      this.skills = [...byId.values()];
      const toolIds = new Set(this.tools.map((tool) => tool.tool_id));
      for (const skill of this.skills) validateSkill(skill, toolIds);
    }

    const toolOverride = await readJsonFile(join(this.runtimeDir, 'tools.json'), null);
    if (toolOverride) {
      const overrides = Array.isArray(toolOverride) ? toolOverride : toolOverride.tools;
      assert(Array.isArray(overrides), 'runtime tools.json 格式无效。');
      const byId = new Map(this.tools.map((tool) => [tool.tool_id, tool]));
      for (const override of overrides) {
        const base = byId.get(override?.tool_id);
        assert(base, '运行时 Tool 覆盖引用了未知 tool_id。', { tool_id: override?.tool_id });
        const merged = { ...base, ...override };
        validateTool(merged);
        byId.set(base.tool_id, merged);
      }
      this.tools = [...byId.values()];
    }
  }

  listSkills() {
    return this.skills.map((skill) => ({
      ...structuredClone(skill),
      last_test: this.skillTests[skill.skill_id] ?? null
    }));
  }

  getSkill(skillId) {
    const skill = this.skills.find((item) => item.skill_id === skillId);
    if (!skill) {
      throw new AppError(404, 'SKILL_NOT_FOUND', 'Skill 不存在。', { skill_id: skillId });
    }
    return skill;
  }

  listTools() {
    return this.tools.map((tool) => structuredClone(tool));
  }

  getTool(toolId) {
    const tool = this.tools.find((item) => item.tool_id === toolId);
    if (!tool) {
      throw new AppError(404, 'TOOL_NOT_FOUND', 'Tool 不存在。', { tool_id: toolId });
    }
    return tool;
  }

  missingToolsForSkill(skill) {
    const enabledTools = new Set(this.tools.filter((tool) => tool.enabled).map((tool) => tool.tool_id));
    return skill.tools.filter((toolId) => !enabledTools.has(toolId));
  }

  async updateSkill(skillId, patch) {
    return this.enqueueMutation(async () => {
      const current = this.getSkill(skillId);
      assert(patch && typeof patch === 'object' && !Array.isArray(patch), '请求体必须是对象。');
      const keys = Object.keys(patch);
      assert(keys.length > 0, '至少提供一个可编辑字段。');
      for (const key of keys) {
        assert(EDITABLE_SKILL_FIELDS.has(key), `字段 ${key} 不可编辑或不存在。`, { field: key });
      }

      const next = structuredClone(current);
      if (Object.hasOwn(patch, 'name')) next.name = patch.name;
      if (Object.hasOwn(patch, 'description')) next.description = patch.description;
      if (Object.hasOwn(patch, 'prompt')) next.prompt = patch.prompt;
      if (Object.hasOwn(patch, 'enabled')) next.enabled = patch.enabled;
      if (Object.hasOwn(patch, 'model')) {
        assert(
          patch.model && typeof patch.model === 'object' && !Array.isArray(patch.model),
          'model 必须是对象。'
        );
        for (const key of Object.keys(patch.model)) {
          assert(EDITABLE_MODEL_FIELDS.has(key), `model.${key} 不可编辑或不存在。`, {
            field: `model.${key}`
          });
        }
        next.model = { ...next.model, ...patch.model };
      }

      const toolIds = new Set(this.tools.map((tool) => tool.tool_id));
      validateSkill(next, toolIds);
      const nextSkills = this.skills.map((skill) => (skill.skill_id === skillId ? next : skill));
      await atomicWriteJson(join(this.runtimeDir, 'skills.json'), { skills: nextSkills });
      this.skills = nextSkills;
      return this.getSkill(skillId);
    });
  }

  async updateTool(toolId, patch) {
    return this.enqueueMutation(async () => {
      const current = this.getTool(toolId);
      assert(patch && typeof patch === 'object' && !Array.isArray(patch), '请求体必须是对象。');
      const keys = Object.keys(patch);
      assert(keys.length > 0, '至少提供一个可编辑字段。');
      for (const key of keys) {
        assert(EDITABLE_TOOL_FIELDS.has(key), `字段 ${key} 不可编辑或不存在。`, { field: key });
      }
      const next = { ...current, ...patch };
      validateTool(next);
      const nextTools = this.tools.map((tool) => (tool.tool_id === toolId ? next : tool));
      await atomicWriteJson(join(this.runtimeDir, 'tools.json'), { tools: nextTools });
      this.tools = nextTools;
      return this.getTool(toolId);
    });
  }

  async recordSkillTest(skillId, input, output) {
    return this.enqueueMutation(async () => {
      this.getSkill(skillId);
      const next = {
        ...this.skillTests,
        [skillId]: {
          at: this.now().toISOString(),
          input,
          output
        }
      };
      await atomicWriteJson(join(this.runtimeDir, 'skill-tests.json'), next);
      this.skillTests = next;
      return next[skillId];
    });
  }
}
