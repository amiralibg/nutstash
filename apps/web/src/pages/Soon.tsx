import { useTranslation } from "react-i18next";

export function Soon({ title }: { title: string }) {
  const { t } = useTranslation();
  return (
    <div className="py-8">
      <h1 className="text-title font-semibold">{title}</h1>
      <p className="mt-2 text-body text-ink-2">{t("soon")}</p>
    </div>
  );
}
