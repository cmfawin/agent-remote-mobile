// 把中英文文案放进页面。文案和取词方法在 i18n.js，手机页面和 Mac 管理页共用。
import {readFileSync} from 'node:fs'
const source=readFileSync(new URL('i18n.js',import.meta.url),'utf8')
export const withText=html=>html.replace('// I18N',()=>source)
