'use client'

import Image from 'next/image'
import Link from 'next/link'
import { LuArrowUpRight, LuShieldCheck } from 'react-icons/lu'

import { useLocaleCode, useT } from '@/components/i18n/LocaleProvider'
import { usePageWebMcp } from '@/initializer/webmcp'
import type { WorkspaceType } from '@/shared/sync/extension-settings'

import { AdminPageFrame } from '../_components/AdminPageFrame'

const TECH_STACK = ['Next.js', 'React', 'TypeScript', 'Tailwind CSS', 'GitHub API', 'Turso (libSQL)', 'IndexedDB']

/**
 * YGGIT-style About & architecture summary panel (`/settings/about` and `/admin/about`).
 */
export function AboutPanel({ workspaceType }: { workspaceType: WorkspaceType }) {
  const t = useT()
  const locale = useLocaleCode()
  const isZh = locale === 'zh'
  const isTeam = workspaceType === 'team'

  usePageWebMcp('about-info', () => [
    {
      name: 'mm_about_get_info',
      description: 'Read Magky workspace architecture and type summary.',
      annotations: { readOnlyHint: true },
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      execute: () => ({ ok: true, product: 'Magky', version: '0.2.3', workspaceType, storage: 'GitHub + Turso', auth: 'Signet SSO / local users' }),
    },
  ])

  const capabilities = isZh
    ? [
        { title: '脚本管理与分发', desc: '源码托管于 Git 仓库，构建产物按 alpha / stable 轨道热更新分发。' },
        { title: 'URL 规则与 Skills', desc: '集中配置通配符匹配规则与可复用的 Agent Skills 工作流。' },
        { title: 'Kiki 智能助手', desc: '支持多渠道大模型、工具调用与跨页共享会话。' },
        { title: '安全与权限控制', desc: '内置 SSRF 防护、敏感信息脱敏与精细化权限审批。' },
        { title: 'WebMCP 开放接口', desc: '全页面实时注册可调用工具，供内置与外部 Agent 协同操作。' },
      ]
    : [
        { title: 'Script Hosting & OTA', desc: 'Source lives in Git; compiled outputs publish across alpha and stable tracks.' },
        { title: 'URL Rules & Skills', desc: 'Centralized wildcard matching rules and reusable Agent Skills workflows.' },
        { title: 'Kiki Assistant', desc: 'Multi-provider LLM support with tool execution and shared cross-page sessions.' },
        { title: 'Security & Permissions', desc: 'SSRF protection, automatic secret redaction, and explicit permission gates.' },
        { title: 'WebMCP Integration', desc: 'Live page-level tool registry enabling internal and external Agent control.' },
      ]

  return (
    <AdminPageFrame titleKey="admin.aboutTitle" subtitleKey="admin.aboutSubtitle">
      <div className="space-y-4">
        {/* Top Hero Card */}
        <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex min-w-0 items-start gap-4">
              <Image src="/logo.png" alt="Magky logo" width={48} height={48} className="shrink-0 rounded-lg" />
              <div className="min-w-0 space-y-1">
                <div className="flex items-baseline gap-2">
                  <h2 className="text-base font-bold tracking-tight text-[var(--mm-ink-strong)]">Magky</h2>
                  <span className="font-mono text-xs text-[var(--mm-ink-muted)]">v0.2.3</span>
                </div>
                <p className="text-xs text-[var(--mm-ink)]">
                  {isZh ? '轻量级 Web 脚本托管与 Kiki 智能自动化工作台' : 'Web script hosting workspace & Kiki intelligent automation platform'}
                </p>
                <p className="text-[11px] text-[var(--mm-ink-muted)]">{isZh ? '源码：GitHub · 运行态：Turso (libSQL)' : 'Source: GitHub · Runtime state: Turso (libSQL)'}</p>
              </div>
            </div>

            <span
              className={`inline-flex shrink-0 items-center rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${
                isTeam
                  ? 'border-[var(--mm-warning-border)] bg-[var(--mm-warning-bg)] text-[var(--mm-warning-text)]'
                  : 'border-[color-mix(in_srgb,var(--mm-accent)_28%,transparent)] bg-[var(--mm-accent-soft)] text-[var(--mm-accent-text)]'
              }`}
            >
              {isTeam ? t('workspace.badgeTeam') : t('workspace.badgePersonal')}
            </span>
          </div>
        </section>

        {/* Two-Column Middle Cards */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5">
            <h3 className="mb-3 border-b border-[var(--mm-border-subtle)] pb-2 text-xs font-bold text-[var(--mm-ink-strong)]">{isZh ? '核心能力' : 'Core Capabilities'}</h3>
            <div className="space-y-3">
              {capabilities.map((cap) => (
                <div key={cap.title} className="space-y-0.5">
                  <div className="text-xs font-semibold text-[var(--mm-ink-strong)]">{cap.title}</div>
                  <p className="text-[11px] leading-relaxed text-[var(--mm-ink-muted)]">{cap.desc}</p>
                </div>
              ))}
            </div>
          </section>

          <div className="flex flex-col gap-4">
            <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5">
              <h3 className="mb-3 border-b border-[var(--mm-border-subtle)] pb-2 text-xs font-bold text-[var(--mm-ink-strong)]">
                {isZh ? '隐私与数据安全' : 'Privacy & Data Security'}
              </h3>
              <div className="space-y-2.5">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[var(--mm-ink-strong)]">
                  <LuShieldCheck className="h-4 w-4 shrink-0 text-[var(--mm-accent-text)]" aria-hidden="true" />
                  <span>{isZh ? '日志仅保存在本地浏览器' : 'Logs stay local to your browser'}</span>
                </div>
                <p className="text-[11px] leading-relaxed text-[var(--mm-ink-muted)]">
                  {isZh
                    ? '操作日志与任务日志仅存储在浏览器 IndexedDB 中，自动限制总容量与单条大小，写入前自动脱敏密钥与令牌。'
                    : 'Operation logs and Agent traces remain in browser IndexedDB with automatic capacity caps and credential redaction.'}
                </p>
                <div className="flex items-center justify-between border-t border-[var(--mm-border-subtle)] pt-2.5 text-xs">
                  <span className="text-[var(--mm-ink-muted)]">{isZh ? '日志敏感信息脱敏' : 'Credential Redaction'}</span>
                  <span className="font-medium text-[var(--mm-success-text)]">{isZh ? '已启用' : 'Enabled'}</span>
                </div>
              </div>
            </section>

            <section className="overflow-hidden rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)]">
              <div className="border-b border-[var(--mm-border-subtle)] px-5 py-3">
                <h3 className="text-xs font-bold text-[var(--mm-ink-strong)]">{isZh ? '诊断与日志' : 'Diagnostics & Logs'}</h3>
              </div>
              <div className="divide-y divide-[var(--mm-border-subtle)]">
                <Link
                  href="/logs"
                  className="flex items-center justify-between px-5 py-3 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)]/60 hover:text-[var(--mm-accent-text)]"
                >
                  <span>{isZh ? '操作日志' : 'Operation Logs'}</span>
                  <LuArrowUpRight className="h-3.5 w-3.5 text-[var(--mm-ink-muted)]" aria-hidden="true" />
                </Link>
                <Link
                  href="/logs/agent"
                  className="flex items-center justify-between px-5 py-3 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)]/60 hover:text-[var(--mm-accent-text)]"
                >
                  <span>{isZh ? '任务日志' : 'Agent Logs'}</span>
                  <LuArrowUpRight className="h-3.5 w-3.5 text-[var(--mm-ink-muted)]" aria-hidden="true" />
                </Link>
                <Link
                  href="/logs/settings"
                  className="flex items-center justify-between px-5 py-3 text-xs font-medium text-[var(--mm-ink)] transition-colors hover:bg-[var(--mm-hover)]/60 hover:text-[var(--mm-accent-text)]"
                >
                  <span>{isZh ? '日志配置' : 'Log Settings'}</span>
                  <LuArrowUpRight className="h-3.5 w-3.5 text-[var(--mm-ink-muted)]" aria-hidden="true" />
                </Link>
              </div>
            </section>
          </div>
        </div>

        {/* Bottom Built With Card */}
        <section className="rounded-lg border border-[var(--mm-border)] bg-[var(--mm-surface)] p-5">
          <h3 className="mb-3 border-b border-[var(--mm-border-subtle)] pb-2 text-xs font-bold text-[var(--mm-ink-strong)]">{isZh ? '技术栈与架构' : 'Built with'}</h3>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {TECH_STACK.map((item) => (
                <span
                  key={item}
                  className="inline-flex items-center rounded-md border border-[var(--mm-border)] bg-[var(--mm-surface-2)] px-2 py-0.5 font-mono text-[11px] text-[var(--mm-ink)]"
                >
                  {item}
                </span>
              ))}
            </div>
            <p className="text-[11px] leading-relaxed text-[var(--mm-ink-muted)]">
              {isZh ? (
                <>
                  身份鉴权：Signet SSO (vercel-2fa) 映射本地 <code className="font-mono">users.signet_sub</code>；构建产物通过 <code className="font-mono">compiled_artifacts</code>{' '}
                  仅保留活跃 <code className="font-mono">alpha</code> / <code className="font-mono">stable</code> 输出。
                </>
              ) : (
                <>
                  Identity: Signet SSO (vercel-2fa) mapped to local <code className="font-mono">users.signet_sub</code>; runtime outputs keep only active{' '}
                  <code className="font-mono">alpha</code> / <code className="font-mono">stable</code> builds in <code className="font-mono">compiled_artifacts</code>.
                </>
              )}
            </p>
          </div>
        </section>
      </div>
    </AdminPageFrame>
  )
}
