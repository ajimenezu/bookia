import { Scissors, Sparkles, Flower2, Stethoscope, Sparkle, type LucideProps } from "lucide-react"
import type { BusinessType } from "@/lib/dictionaries"

interface BusinessTypeIconProps extends LucideProps {
  businessType?: BusinessType | null
}

/**
 * Renders the icon for a business type. A static component (instead of
 * `const Icon = getBusinessIcon(type); <Icon />`) so React never sees a
 * component created during render. Keep in sync with `lib/business-icons.ts`.
 */
export function BusinessTypeIcon({ businessType, ...props }: BusinessTypeIconProps) {
  switch (businessType) {
    case "BARBERIA":
      return <Scissors {...props} />
    case "SALON_BELLEZA":
      return <Sparkles {...props} />
    case "SPA":
      return <Flower2 {...props} />
    case "CLINICA":
      return <Stethoscope {...props} />
    default:
      return <Sparkle {...props} />
  }
}
