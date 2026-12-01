import AltheaOverlay from '@/components/overlay/AltheaOverlay'
import ActivityWorkspace from './ActivityWorkspace'

export interface ActivityModalProps {
  onClose: () => void
}

export default function ActivityModal({ onClose }: ActivityModalProps) {
  return (
    <AltheaOverlay
      open={true}
      onClose={onClose}
      title="Actividad libre"
      description="Entrenamiento sin restricciones: registrá series, repeticiones y peso."
      closeLabel="Cerrar actividad"
    >
      <div className="flex flex-col items-start gap-4">
        <ActivityWorkspace />
      </div>
    </AltheaOverlay>
  )
}