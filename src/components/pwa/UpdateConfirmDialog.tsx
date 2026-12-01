import AltheaOverlay from '@/components/overlay/AltheaOverlay'

interface Props {
  open: boolean
  onCancel: () => void
  onConfirm: () => void
}

/** Confirmación de actualización con la arquitectura global de overlay. */
export default function UpdateConfirmDialog({ open, onCancel, onConfirm }: Props) {
  return (
    <AltheaOverlay
      open={open}
      onClose={onCancel}
      title="¿Actualizar Althea?"
      description="La app se reiniciará. Tus datos están seguros."
      primaryAction={{
        label: "Actualizar",
        onClick: onConfirm,
      }}
      secondaryAction={{
        label: "Cancelar",
        onClick: onCancel,
      }}
    />
  )
}