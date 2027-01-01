/** Stored codes; translated labels live in the locale catalogues. */
export const GroupType = {
  Choir: "choir",
  Section: "section",
  Board: "board",
  GigGroup: "gig-group",
  GigCommittee: "gig-committee",
  SocialCommittee: "social-committee",
  ConcertCommittee: "concert-committee",
  RecruitmentCommittee: "recruitment-committee",
  TourCommittee: "tour-committee",
  NominationCommittee: "nomination-committee",
  WebTeam: "web-team",
  ParentsMeeting: "parents-meeting",
  Archives: "archives",
  MemorisationCommittee: "memorisation-committee",
  GreenBookCommittee: "green-book-committee",
  BlackBookCommittee: "black-book-committee",
  AnniversaryCommittee: "anniversary-committee",
  Other: "other"
} as const

export type GroupType = (typeof GroupType)[keyof typeof GroupType]

/** Stored codes; translated labels belong to the Position definitions. */
export const PositionCode = {
  Chair: "ordforande",
  ViceChair: "vice-ordforande",
  Treasurer: "kassor",
  Secretary: "sekreterare",
  PublicRelationsOfficer: "pr-mastare",
  FirstConcertMaster: "forsta-konsertmastare",
  OrganisationGigCoordinator: "csk-gigmastare",
  SocialCoordinator: "sexmastare",
  DeputySocialCoordinator: "sexmastarinna",
  FinancialOfficer: "ekonomiskt-ansvarig",
  Conductor: "dirigent",
  MusicLibrarian: "notfiskal",
  ChoirConcertMaster: "choir-konsertmastare",
  ChoirGigCoordinator: "choir-gigmastare",
  SectionParent: "stamforalder",
  GigLeader: "gigledare"
} as const

export type PositionCode = (typeof PositionCode)[keyof typeof PositionCode]
