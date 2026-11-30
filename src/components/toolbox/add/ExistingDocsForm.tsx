import { useState } from 'react'
import { LinkToCard } from '@/components/menu/shared/LinkToCard'
import { LinkToSidePanel, LINK_TO_SIDE_SIZE } from '@/components/menu/shared/LinkToSidePanel'
import { createDocumentRelations } from '@/services/workspace'
import { announceRelationsChanged } from '@/lib/relation-events'
import { PickDocumentsCard } from '@/components/menu/shared/PickDocumentsCard'
import { useToastHelpers } from '@/hooks/useToastHelpers'
import { useToolbox } from '../use-toolbox'
import type { RelateSeed } from '../toolbox-context'
import { useAddTarget, linkExistingDocuments } from './useAddTarget'

// Opens PickDocumentsCard as a flat right-docked panel (no backdrop dim, same
// treatment as document-list.tsx's own "Add existing…" action) rather than
// swapping it into the Add panel's body — the picker's two-step
// workspace/tree shell doesn't fit the panel's narrow fixed width.
export function ExistingDocsForm() {
  const { state } = useToolbox()
  return state.addRelateTo ? <RelateExistingForm seed={state.addRelateTo} /> : <LinkExistingForm />
}

// Opened from "Add related document…": an existing document becomes related
// to the selection instead of being filed at the current path.
function RelateExistingForm({ seed }: { seed: RelateSeed }) {
  const { openAddPicker, closeAdd } = useToolbox()
  const { showSuccessToast, showErrorToast } = useToastHelpers()
  const [saving, setSaving] = useState(false)
  const count = seed.documents.length
  return (
    <LinkToSidePanel onClose={() => { if (!saving) openAddPicker() }}>
      <LinkToCard
        sizeClassName={LINK_TO_SIDE_SIZE}
        title={`Relate ${count} document${count === 1 ? '' : 's'} to…`}
        tabs={['relations']}
        fixedWorkspaceName={seed.workspaceName}
        documentCount={count}
        saving={saving}
        relationExcludeIds={new Set(seed.documents.map(doc => doc.id))}
        onClose={openAddPicker}
        onConfirm={() => {}}
        onConfirmRelation={async ({ predicate, direction, targetIds }) => {
          setSaving(true)
          try {
            for (const doc of seed.documents) await createDocumentRelations(seed.workspaceName, doc.id, predicate, targetIds, direction)
            const edges = count * targetIds.length
            showSuccessToast(`Created ${edges} relation${edges === 1 ? '' : 's'}`)
            announceRelationsChanged()
            closeAdd()
          } catch (err) {
            showErrorToast(err instanceof Error ? err.message : 'Failed to create relations')
          } finally {
            setSaving(false)
          }
        }}
      />
    </LinkToSidePanel>
  )
}

function LinkExistingForm() {
  const { openAddPicker, closeAdd } = useToolbox()
  const target = useAddTarget()
  const { showSuccessToast, showErrorToast } = useToastHelpers()
  const [saving, setSaving] = useState(false)

  const handleConfirm = async (documentIds: number[]) => {
    setSaving(true)
    try {
      await linkExistingDocuments(target, documentIds)
      showSuccessToast(`${documentIds.length} document${documentIds.length !== 1 ? 's' : ''} added`)
      closeAdd()
    } catch (err) {
      showErrorToast(err instanceof Error ? err.message : 'Failed to add documents')
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      {/* Mobile: M1/M2-style drawer over a scrim instead of a flat right dock */}
      <div className="fixed inset-0 z-picker-scrim bg-scrim animate-fade-in md:hidden" onClick={() => openAddPicker()} aria-hidden />
      <div className="fixed inset-y-0 right-0 z-picker flex items-stretch py-2 pr-2 max-md:bottom-2 max-md:left-2 max-md:top-2 max-md:py-0 max-md:pr-0 max-md:animate-fade-in">
        <PickDocumentsCard
          sizeClassName="h-full w-[420px] max-w-full max-md:w-full max-md:shadow-elevation-5"
          fixedWorkspaceName={target?.mode === 'workspace' ? target.workspaceName : undefined}
          saving={saving}
          onConfirm={handleConfirm}
          onClose={openAddPicker}
        />
      </div>
    </>
  )
}
