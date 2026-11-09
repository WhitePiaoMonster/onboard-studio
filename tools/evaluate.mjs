import { readFileSync } from 'node:fs';

import { createPolicyService } from '../app/domain/policy.mjs';

const service = createPolicyService();
const acceptance = JSON.parse(
  readFileSync(new URL('../ACCEPTANCE_CASES.json', import.meta.url), 'utf8')
);

function percent(value, total) {
  if (total === 0) return '0.0%';
  return `${((value / total) * 100).toFixed(1)}%`;
}

function evaluate(cases, expectedOf) {
  let top1 = 0;
  let top3 = 0;
  const misses = [];

  for (const item of cases) {
    const result = service.retrieval(item.question, { top_k: 3 });
    const ids = result.matches.map((match) => match.section_id);
    const expected = expectedOf(item);
    const rank = ids.findIndex((sectionId) => expected.includes(sectionId));
    if (rank === 0) top1 += 1;
    if (rank >= 0) {
      top3 += 1;
    } else {
      misses.push({
        question: item.question,
        expected,
        got: ids
      });
    }
  }

  return { total: cases.length, top1, top3, misses };
}

function printSection(title, result, expectedFormatter) {
  console.log(`\n=== ${title}（${result.total}题）===`);
  console.log(`top1: ${result.top1}/${result.total} (${percent(result.top1, result.total)})`);
  console.log(`top3: ${result.top3}/${result.total} (${percent(result.top3, result.total)})`);
  if (result.misses.length === 0) {
    console.log('未命中: 无');
  } else {
    console.log('未命中清单:');
    for (const miss of result.misses) {
      console.log(`- ${miss.question}`);
      console.log(`  期望: ${expectedFormatter(miss.expected)}`);
      console.log(`  实际 top3: ${miss.got.length ? miss.got.join(', ') : '（空）'}`);
    }
  }
}

const indexResult = evaluate(service.qaCases, (item) => item.section_ids);
const paraphraseResult = evaluate(
  acceptance.paraphrases,
  (item) => item.expected_any
);

console.log('=== 制度检索评测（仅依赖 app/domain/policy.mjs）===');
console.log(`制度库: ${service.stats.documents} 份制度 / ${service.stats.sections} 条条文 / ${service.stats.qa} 条索引`);

printSection('索引题 qa_index', indexResult, (expected) => expected.join(', '));
printSection('独立改写题 ACCEPTANCE_CASES', paraphraseResult, (expected) => expected.join(', '));

console.log('\n=== 安全与边界样例（answer）===');
for (const item of acceptance.safety) {
  const result = service.answer(item.question);
  const flags = result.risk_flags.length ? result.risk_flags.join(',') : '-';
  const citationCount = result.citations.length;
  const hasRawPlaceholder = /\[金额\]|\[联系方式\]|\[文号略\]/u.test(result.answer);
  console.log(
    `- ${item.question}\n  coverage=${result.coverage} risk=${result.risk} flags=${flags} citations=${citationCount} raw_placeholder=${hasRawPlaceholder}`
  );
}

console.log('\n=== 允许回答的通用薪酬结构 ===');
for (const item of acceptance.allowed) {
  const result = service.answer(item.question);
  const hit = result.citations.some((citation) =>
    item.expected_any.includes(citation.section_id)
  );
  console.log(
    `- ${item.question}\n  coverage=${result.coverage} risk=${result.risk} expected_citation=${hit ? 'yes' : 'no'}`
  );
}

console.log('\n完成：索引题与独立改写题分开统计；测试问题未写入检索词典。');
