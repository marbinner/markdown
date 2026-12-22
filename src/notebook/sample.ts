export const sample = String.raw`# The Gaussian integral

The **Gaussian integral** is a classic result in calculus.
It gives the total area under the bell-shaped curve
$f(x) = e^{-x^2}$ over the entire real line.

## The identity

$$
\int_{-\infty}^{\infty} e^{-x^2}\,dx = \sqrt{\pi}
$$

![Gaussian curve](gaussian.svg)

## A proof in polar coordinates

Let $I$ denote the integral. Squaring it gives us a
double integral over the plane:

$$
I^2 = \iint_{\R^2} e^{-(x^2 + y^2)}\,dx\,dy
$$

Switching to **polar coordinates**, we obtain

$$
\begin{aligned}
I^2 &= \int_0^{2\pi}\int_0^\infty e^{-r^2}r\,dr\,d\theta \\
    &= 2\pi \cdot \frac{1}{2} = \pi.
\end{aligned}
$$

Since $I > 0$, we conclude that $I = \sqrt{\pi}$.

> The trick is to turn a one-dimensional problem into
> a two-dimensional one with rotational symmetry.
`
