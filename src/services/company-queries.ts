import 'server-only';
import { z } from 'zod';
import type { PdfCompany } from '@/lib/pdf/document';
import { createClient } from '@/lib/supabase/server';

// Fiche de l'entreprise telle que la base la renvoie, et logo prêt à intégrer dans un PDF.

const row = z.object({
  name: z.string(),
  legal_name: z.string().nullable(),
  rccm: z.string().nullable(),
  national_id: z.string().nullable(),
  tax_number: z.string().nullable(),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  logo_path: z.string().nullable(),
  receipt_footer: z.string().nullable(),
});
export type CompanyRow = z.infer<typeof row>;

export async function getCompany(organizationId: string): Promise<CompanyRow | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from('organizations')
    .select('name, legal_name, rccm, national_id, tax_number, address, phone, email, logo_path, receipt_footer')
    .eq('id', organizationId)
    .maybeSingle();
  const parsed = row.safeParse(data);
  return parsed.success ? parsed.data : null;
}

const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg' };

/**
 * Le logo en « data URL ». Le chemin doit appartenir à l'entreprise : le premier
 * dossier est son identifiant (le stockage le vérifie aussi). Nul si absent ou illisible.
 */
export async function logoDataUrl(organizationId: string, path: string | null | undefined): Promise<string | null> {
  if (!path || !path.startsWith(`${organizationId}/`) || path.includes('..')) return null;
  const mime = MIME[path.split('.').pop()?.toLowerCase() ?? ''];
  if (!mime) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.storage.from('org-logos').download(path);
  if (error || !data || data.size > 1024 * 1024) return null;
  const bytes = Buffer.from(await data.arrayBuffer());
  return `data:${mime};base64,${bytes.toString('base64')}`;
}

/** Coordonnées de l'entreprise pour un en-tête, sans le logo. */
export function companyFields(company: CompanyRow): PdfCompany {
  return {
    name: company.name,
    legalName: company.legal_name,
    address: company.address,
    phone: company.phone,
    rccm: company.rccm,
    nationalId: company.national_id,
    taxNumber: company.tax_number,
  };
}

/** En-tête commun des états de sortie : coordonnées et logo de l'entreprise. */
export async function companyHeader(organizationId: string, fallbackName: string): Promise<PdfCompany> {
  const company = await getCompany(organizationId);
  if (!company) return { name: fallbackName };
  return { ...companyFields(company), logo: await logoDataUrl(organizationId, company.logo_path) };
}
