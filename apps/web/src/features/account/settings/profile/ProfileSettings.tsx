import { useSuspenseQuery } from "@tanstack/react-query"
import { useTranslations } from "@/core/i18n/translations"
import { AvatarEditor, EditProfileForm } from "@/features/members"
import { profileEditorQuery } from "@/features/members/queries"
import { Card, CardContent } from "@/shared/ui/base/card"
import { EmailVerification } from "./email-verification"
import { UsernameSetting } from "./username-setting"

export function ProfileSettings({
  member
}: {
  member: { id: string; email: string; emailVerified: boolean; username?: string | null }
}) {
  const common = useTranslations("Common")
  const { data: voices } = useSuspenseQuery(profileEditorQuery(member.id))
  return (
    <div className="flex flex-col gap-3">
      <Card size="sm">
        <CardContent className="flex flex-col divide-y">
          <AvatarEditor memberId={member.id} />
          <dl className="grid gap-3 pt-3">
            <div>
              <dt className="text-sm font-medium">{common("email")}</dt>
              <dd className="mt-1 text-sm text-muted-foreground">
                <EmailVerification email={member.email} initialVerified={member.emailVerified} />
              </dd>
            </div>
            <UsernameSetting initialUsername={member.username ?? ""} />
          </dl>
        </CardContent>
      </Card>
      <EditProfileForm memberId={member.id} initialVoices={voices} />
    </div>
  )
}
