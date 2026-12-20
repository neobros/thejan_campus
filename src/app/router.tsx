import { coursesOnly } from '@/config/launch'
import type { ComponentType } from 'react'
import { createBrowserRouter, replace, type LoaderFunction, type RouteObject } from 'react-router'
import { queries } from '@/api/queries'
import { RootLayout } from '@/components/layout/RootLayout'
import { setFormatLocale } from '@/lib/format'
import { BootScreen, RootErrorBoundary, RouteErrorBoundary } from '@/pages/errors'
import { queryClient } from './queryClient'

type PageModule = { default: ComponentType; loader?: LoaderFunction }

/** Lazy route: each page is its own chunk; a module may export a `loader`. */
function page(load: () => Promise<PageModule>): Pick<RouteObject, 'lazy'> {
  return {
    lazy: async () => {
      const module = await load()
      return module.loader ? { Component: module.default, loader: module.loader } : { Component: module.default }
    },
  }
}

async function rootLoader() {
  const [settings] = await Promise.all([
    queryClient.ensureQueryData(queries.settings()),
    queryClient.ensureQueryData(queries.navigation()),
  ])
  setFormatLocale(settings.locale)
  return null
}

export const router = createBrowserRouter([
  {
    id: 'root',
    path: '/',
    loader: rootLoader,
    shouldRevalidate: () => false,
    Component: RootLayout,
    ErrorBoundary: RootErrorBoundary,
    HydrateFallback: BootScreen,
    children: [
      {
        ErrorBoundary: RouteErrorBoundary,
        children: [
          { path: 'courses', ...page(() => import('@/pages/courses/CoursesPage')) },
          { path: 'courses/category/:slug', ...page(() => import('@/pages/courses/CourseCategoryPage')) },
          { path: 'courses/:slug', ...page(() => import('@/pages/courses/CourseDetailPage')) },
          { path: 'apply', ...page(() => import('@/pages/ApplyFormPage')) },
          { path: 'admin/*', ...page(() => import('@/pages/admin/AdminPage')) },
          ...(coursesOnly ? [
            { index: true, ...page(() => import('@/pages/ComingSoonPage')) },
            { path: '*', ...page(() => import('@/pages/ComingSoonPage')) },
          ] : [
            { index: true, ...page(() => import('@/pages/HomePage')) },
            { path: 'home', loader: () => replace('/') },
            { path: 'about', ...page(() => import('@/pages/AboutPage')) },
            { path: 'about/accreditation', loader: () => replace('/partners') },
            { path: 'campuses/:slug', ...page(() => import('@/pages/campuses/CampusDetailPage')) },
            { path: 'news', ...page(() => import('@/pages/news/NewsPage')) },
            { path: 'news/:slug', ...page(() => import('@/pages/news/ArticlePage')) },
            { path: 'events', ...page(() => import('@/pages/events/EventsPage')) },
            { path: 'events/:slug', ...page(() => import('@/pages/events/EventPage')) },
            { path: 'policies/:slug', ...page(() => import('@/pages/policies/PolicyPage')) },
            { path: 'apply/confirmation', ...page(() => import('@/pages/apply/ApplyConfirmationPage')) },
            { path: 'enquire', ...page(() => import('@/pages/EnquirePage')) },
            { path: 'search', ...page(() => import('@/pages/SearchPage')) },
            // The CMS resolves every other path. Unpublished and unknown pages raise a route 404.
            { path: '*', ...page(() => import('@/pages/ContentPage')) },
          ] satisfies RouteObject[]),
        ],
      },
    ],
  },
])
