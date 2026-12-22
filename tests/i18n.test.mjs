import test from 'node:test'
import assert from 'node:assert/strict'
import { check, sources } from './i18n-check.mjs'
import { t, setLanguage, either } from '../src/shared/i18n.mjs'

test('every interface text has English, and no Chinese is left outside t()', () => {
  const { problems } = check(sources())
  assert.deepEqual(problems, [])
})
test('t() follows the chosen language and fills placeholders', () => {
  setLanguage('zh')
  assert.equal(t('已用 {percent}%', { percent: 12 }), '已用 12%')
  setLanguage('en')
  assert.equal(t('已用 {percent}%', { percent: 12 }), '12% used')
  assert.equal(t('没有这条译文'), '没有这条译文')
  setLanguage('fr')
  assert.equal(t('套餐额度'), 'Plan usage limits')
  assert.ok(either('Plan usage limits', '套餐额度') && either('套餐额度', '套餐额度'))
})
