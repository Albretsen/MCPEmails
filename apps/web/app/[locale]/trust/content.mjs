import { questionnaire } from './questionnaire.mjs';
import { REVIEW_LOCALES, reviewCopy } from './review.mjs';

// The EU badge on the homepage links directly to #region. Use the same
// wording about hosting, processing and transfers as the downloadable review.
export const TRUST_LOCALES = REVIEW_LOCALES;

// Longer search snippets for the Chinese, Japanese and Korean pages.
const searchDetails = {
  zh: '查看处理地点、跨境传输、只读权限、发送前审批与删除限制，对比各方案的安全功能，并下载含有 25 个问题的安全问卷和数据处理协议。',
  ja: '処理地域や国外移転、読み取り専用権限、送信承認をプラン別に確認し、質問票とデータ処理契約をダウンロードできます。',
  ko: ' 처리 지역과 요금제별 읽기 권한, 전송 승인을 비교하고 보안 질문서와 데이터 처리 계약을 받으세요.',
};

export function trustPageCopy(locale) {
  const copy = reviewCopy(locale);
  const locations = questionnaire(locale).sections[1];
  return {
    meta: { title: copy.title, description: copy.lead + (searchDetails[locale] ?? '') },
    cards: [{
      id: 'region',
      title: locations.title,
      body: [0, 1, 3].map(index => locations.items[index].a).join(' '),
    }],
  };
}
