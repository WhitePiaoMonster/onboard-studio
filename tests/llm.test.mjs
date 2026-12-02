import test from 'node:test';
import assert from 'node:assert/strict';

import { createLlmClient, llmOptionsFromEnv } from '../app/infra/llm.mjs';
import { executeSkillWithModel, LLM_SKILL_TYPES } from '../app/llm-skills.mjs';

function structureContext() {
  return {
    classification: {
      primary: 'leave',
      topics: [{ id: 'leave', label: '假期' }],
      compound: false,
      privacy: false,
      capability: false,
      needsClarification: true
    },
    employee: { employee_id: 'E001', department: '研发部', stage: 'day1' },
    toolOutputs: {}
  };
}

function communicationContext() {
  return {
    classification: { topics: [{ id: 'leave', label: '年假' }] },
    employee: { employee_id: 'E001', department: '研发部', stage: 'day1' },
    toolOutputs: {
      'tool-contacts': {
        contacts: [{ name: '张老师', title: 'HR 专员', hours: '工作日 09:00-18:00' }]
      }
    }
  };
}

function fakeLlm(response, { throws = null } = {}) {
  return {
    provider: 'deepseek',
    model: 'deepseek-chat',
    async chatJson() {
      if (throws) throw throws;
      return { data: response, model: 'deepseek-chat' };
    }
  };
}

const structureSkill = {
  skill_id: 'skill-structure',
  type: 'structure',
  prompt: '只抽取问题结构，不回答事实。',
  model: { name: '', temperature: 0.1, max_tokens: 400 },
  timeout_ms: 8000
};

const communicationSkill = {
  skill_id: 'skill-communication',
  type: 'communication',
  prompt: '根据联系人事实写沟通话术。',
  model: { name: '', temperature: 0.3, max_tokens: 300 },
  timeout_ms: 8000
};

test('未配置密钥时不创建模型客户端', () => {
  assert.equal(llmOptionsFromEnv({}), null);
  assert.equal(createLlmClient({ apiKey: '' }), null);
  assert.equal(createLlmClient(null), null);
  assert.deepEqual(LLM_SKILL_TYPES, ['structure', 'communication']);
});

test('环境变量解析使用 DeepSeek 默认值', () => {
  const options = llmOptionsFromEnv({ LLM_API_KEY: 'test-key' });
  assert.equal(options.baseUrl, 'https://api.deepseek.com');
  assert.equal(options.model, 'deepseek-chat');
  assert.equal(options.provider, 'deepseek');
  assert.equal(options.timeoutMs, 8000);
  assert.equal(options.apiKey, 'test-key');
});

test('模型客户端发送 OpenAI 兼容请求并解析 JSON', async () => {
  let captured = null;
  const client = createLlmClient({
    apiKey: 'test-key',
    baseUrl: 'https://api.deepseek.com/',
    model: 'deepseek-chat',
    fetchImpl: async (url, init) => {
      captured = { url, init };
      return {
        ok: true,
        status: 200,
        json: async () => ({
          model: 'deepseek-chat',
          choices: [{ message: { content: '{"summary":"测试"}' } }],
          usage: { total_tokens: 12 }
        })
      };
    }
  });
  const result = await client.chatJson({
    messages: [{ role: 'user', content: '你好' }],
    temperature: 0,
    maxTokens: 20
  });
  assert.equal(captured.url, 'https://api.deepseek.com/chat/completions');
  assert.equal(captured.init.headers.authorization, 'Bearer test-key');
  const body = JSON.parse(captured.init.body);
  assert.equal(body.model, 'deepseek-chat');
  assert.equal(body.response_format.type, 'json_object');
  assert.equal(body.stream, false);
  assert.deepEqual(result.data, { summary: '测试' });
});

test('模型服务 HTTP 错误不会泄露响应正文', async () => {
  const client = createLlmClient({
    apiKey: 'test-key',
    fetchImpl: async () => ({ ok: false, status: 401, json: async () => ({ secret: 'leak' }) })
  });
  await assert.rejects(
    () => client.chatJson({ messages: [] }),
    (error) => error.code === 'LLM_HTTP_ERROR' && !error.message.includes('leak')
  );
});

test('无模型客户端时两个 Skill 保持原有本地输出', async () => {
  const structure = await executeSkillWithModel(structureSkill, { question: '年假多少天' }, structureContext());
  assert.equal(structure.intent, 'leave');
  assert.equal(structure.model, undefined);

  const communication = await executeSkillWithModel(
    communicationSkill,
    { question: '年假找谁咨询' },
    communicationContext()
  );
  assert.match(communication.answer, /张老师/u);
  assert.equal(communication.model, undefined);
});

test('问题结构化调用模型但保留本地意图与隐私判断', async () => {
  const output = await executeSkillWithModel(
    structureSkill,
    { question: '两个孩子的育儿假能叠加吗' },
    structureContext(),
    { llm: fakeLlm({ summary: '用户在询问育儿假能否叠加。', missing_info: ['所在地区'] }) }
  );
  assert.equal(output.intent, 'leave');
  assert.equal(output.privacy, false);
  assert.equal(output.model_summary, '用户在询问育儿假能否叠加。');
  assert.ok(output.missing_info.includes('所在地区'));
  assert.equal(output.model.used, true);
  assert.equal(output.model.provider, 'deepseek');
});

test('沟通话术使用模型文案但联系人和免责声明仍由本地生成', async () => {
  const output = await executeSkillWithModel(
    communicationSkill,
    { question: '年假找谁咨询' },
    communicationContext(),
    { llm: fakeLlm({ message: '您好，我想咨询年假相关事项，方便时请回复，谢谢。' }) }
  );
  assert.match(output.answer, /张老师/u);
  assert.match(output.answer, /您好，我想咨询年假相关事项/u);
  assert.match(output.answer, /没有发送消息、预约或通知任何人的能力/u);
  assert.equal(output.model.used, true);
});

test('模型输出包含联系方式或办理承诺时回退本地规则', async () => {
  const output = await executeSkillWithModel(
    communicationSkill,
    { question: '年假找谁咨询' },
    communicationContext(),
    { llm: fakeLlm({ message: '请拨打 13800000001，我们已通知 HR。' }) }
  );
  assert.equal(output.model.used, false);
  assert.equal(output.model.fallback, true);
  assert.doesNotMatch(output.answer, /13800000001/u);
  assert.match(output.answer, /张老师/u);
});

test('模型超时或异常时回退本地规则', async () => {
  const error = Object.assign(new Error('timeout'), { code: 'LLM_TIMEOUT' });
  const output = await executeSkillWithModel(
    structureSkill,
    { question: '年假多少天' },
    structureContext(),
    { llm: fakeLlm(null, { throws: error }) }
  );
  assert.equal(output.intent, 'leave');
  assert.equal(output.model.fallback, true);
  assert.equal(output.model.error, 'LLM_ERROR');
});
