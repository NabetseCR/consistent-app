import type { MedicationsRepo } from '../data/medications-repo'
import { MedicationsSection } from './MedicationsSection'

/** Care: today's doses and medications (appointments join in the next PR). */
export function CarePage({ medications }: { medications: MedicationsRepo }) {
  return (
    <div className="flex flex-col gap-4">
      <h2 className="text-xl font-semibold">Care</h2>
      <MedicationsSection repo={medications} />
    </div>
  )
}
