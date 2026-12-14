import type { AppointmentsRepo } from '../data/appointments-repo'
import type { MedicationsRepo } from '../data/medications-repo'
import { AppointmentsSection } from './AppointmentsSection'
import { MedicationsSection } from './MedicationsSection'

/** Care: today's doses, medications and upcoming appointments. */
export function CarePage({ medications, appointments }: { medications: MedicationsRepo; appointments: AppointmentsRepo }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">Care</h2>
      <MedicationsSection repo={medications} />
      <AppointmentsSection repo={appointments} />
    </div>
  )
}
