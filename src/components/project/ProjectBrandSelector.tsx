import { Dna } from "lucide-react";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ProjectBrandProfile } from "@/lib/project-brand";

const NO_BRAND = "none";

export interface ProjectBrandSelectorProps {
  id: string;
  profiles: ProjectBrandProfile[];
  value: string | null;
  onChange: (value: string | null) => void;
  isLoading?: boolean;
  disabled?: boolean;
}

export function ProjectBrandSelector({
  id,
  profiles,
  value,
  onChange,
  isLoading = false,
  disabled = false,
}: ProjectBrandSelectorProps) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Dna className="h-3.5 w-3.5 text-primary" />
        Marca vinculada
      </Label>
      <Select
        value={value ?? NO_BRAND}
        onValueChange={(next) => onChange(next === NO_BRAND ? null : next)}
        disabled={disabled || isLoading}
      >
        <SelectTrigger id={id} aria-label="Marca vinculada">
          <SelectValue placeholder={isLoading ? "Carregando marcas..." : "Sem marca"} />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={NO_BRAND}>Sem marca</SelectItem>
          {profiles.map((profile) => (
            <SelectItem key={profile.id} value={profile.id}>
              {profile.name}{profile.is_default ? " (padrão)" : ""}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
