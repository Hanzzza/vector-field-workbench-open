import { setLanguage, useLanguage } from '../platform/locale'

export function LanguageSwitch({ compact = false }: { compact?: boolean }) {
  const language = useLanguage()
  const zh = language === 'zh'
  if (compact)
    return (
      <button
        className="change-language"
        type="button"
        onClick={() => setLanguage(zh ? 'en' : 'zh')}
        aria-label={zh ? 'Switch to English' : '切换到中文'}
        title={zh ? 'Switch to English' : '切换到中文'}
        lang={zh ? 'en' : 'zh-CN'}
      >
        <Globe />
        {zh ? 'EN' : '中文'}
      </button>
    )
  return (
    <div className="site-languages" role="group" aria-label={zh ? '语言' : 'Language'}>
      <Globe />
      <button lang="en" aria-label="English" aria-pressed={!zh} onClick={() => setLanguage('en')}>
        EN
      </button>
      <span aria-hidden="true">/</span>
      <button lang="zh-CN" aria-label="中文" aria-pressed={zh} onClick={() => setLanguage('zh')}>
        中文
      </button>
    </div>
  )
}
function Globe() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="16"
      height="16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="9" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18" />
    </svg>
  )
}
