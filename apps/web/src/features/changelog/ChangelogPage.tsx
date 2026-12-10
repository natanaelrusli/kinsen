import { Stack } from '@astryxdesign/core/Stack'
import { PageHeader } from '../../shared/components/Primitives'
import { formatDate } from '../../shared/format/date'
import { releases, type ChangeKind } from './changelog'

const kindLabels: Record<ChangeKind, string> = { new: 'New', improved: 'Improved', fixed: 'Fixed' }

export function ChangelogPage() {
  return (
    <Stack as="div" gap={0}>
      <PageHeader eyebrow="WHAT’S NEW" title="Changelog" description={`You are running Kinsen ${__APP_VERSION__}. Here is what changed in each release.`} />
      <Stack as="div" className="changelog-list" gap={4}>
        {releases.map((release) => (
          <section key={release.version} className="section-block changelog-release" aria-labelledby={`release-${release.version}`}>
            <Stack as="div" direction="horizontal" className="section-heading">
              <Stack as="div" style={{ display: 'block' }}>
                <p className="eyebrow">{formatDate(release.date, { day: 'numeric', month: 'short', year: 'numeric' })}</p>
                <h2 id={`release-${release.version}`}>{release.version} · {release.title}</h2>
              </Stack>
              {release.version === __APP_VERSION__ && <span className="count-pill">Current</span>}
            </Stack>
            <ul className="changelog-changes">
              {release.changes.map((change) => (
                <li key={change.text}><span className={`changelog-kind is-${change.kind}`}>{kindLabels[change.kind]}</span>{change.text}</li>
              ))}
            </ul>
          </section>
        ))}
      </Stack>
    </Stack>
  )
}
