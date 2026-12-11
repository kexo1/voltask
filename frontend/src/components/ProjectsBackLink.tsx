import backIcon from '../assets/icons/back.svg'
import AppIcon from './AppIcon'
import { Link } from 'react-router-dom'
import { teamProjectsPath } from '../pages/workspaceApi'

export default function ProjectsBackLink({
  toTeams = false,
  teamId,
}: {
  toTeams?: boolean
  teamId?: string
}) {
  const to = toTeams ? '/teams' : teamId ? teamProjectsPath(teamId) : '/projects'
  const label = toTeams ? 'Všetky tímy' : teamId ? 'Tímové projekty' : 'Všetky projekty'
  return (
    <Link className="app-button app-button--secondary" to={to}>
      <AppIcon src={backIcon} />
      {label}
    </Link>
  )
}
