import type { ReactNode } from 'react'
import { Outlet, useLocation } from 'react-router'
import { GuestMoveNotice } from '../components/AccountNotices'
import TabBar from './TabBar'
import TopBar from './TopBar'

// Top-level screens: logo header + bottom tab bar.
// Used as a layout route (draws <Outlet />) or as a wrapper around `children` (Home).
// Screens about the user's trips, where "move this device's trips into the account?" belongs.
const TRIP_SCREENS = new Set(['/', '/trips'])

export default function TabLayout({ children }: { children?: ReactNode }) {
  const path = useLocation().pathname
  return (
    <>
      <TopBar variant="tab" />
      {TRIP_SCREENS.has(path) && <GuestMoveNotice />}
      <main className="app-frame__main">{children ?? <Outlet />}</main>
      <TabBar />
    </>
  )
}
